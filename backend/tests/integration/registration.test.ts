import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { athleteBody, createTestDatabase, DECL, loginAdmin, loginDojo, multipart, PDF, setupHarness, type Agent, type Harness } from "../helpers";
import { createPool } from "../../src/config/db";
import { runMigrations } from "../../src/db/migrate";

let h: Harness;
beforeAll(async () => { h = await setupHarness(); });
afterAll(async () => { await h.close(); });
beforeEach(async () => {
  h.clock.now = new Date("2026-12-28T03:30:00Z");
  h.hooks.afterCategoriesWritten = undefined;
  // Reset batas percobaan login agar banyaknya login antar-test tidak memicu 429.
  const keys = await h.redis.keys("rl:login:*");
  if (keys.length) await h.redis.del(...keys);
});

const count = async (sql: string, params: unknown[] = []) => Number((await h.pool.query(sql, params)).rows[0].n);

/**
 * Pindahkan jam palsu lalu login ulang dengan agent yang sama.
 * Sesi pelatih berlaku maksimal 24 jam sejak login, jadi lompatan berhari-hari membuat sesi lama
 * kedaluwarsa (perilaku yang benar). Di dunia nyata pelatih juga login ulang.
 */
async function travel(a: Agent, iso: string, dojo = h.dojo1) {
  h.clock.now = new Date(iso);
  Object.assign(a, await loginDojo(h, dojo));
}

describe("event publik", () => {
  it("handbook PDF: ETag + boleh di-cache, 304 bila versi sama, versi baru bila diganti", async () => {
    const url = "/events/samurai-dream-cup-ii-2027/handbook";
    await h.pool.query(
      `INSERT INTO event_documents (id, event_id, kind, file_name, mime_type, file_data, updated_at)
       VALUES ($1, $2, 'handbook', 'juklak.pdf', 'application/pdf', $3, '2026-12-01T00:00:00Z')
       ON CONFLICT (event_id, kind) DO UPDATE SET file_data = EXCLUDED.file_data, updated_at = EXCLUDED.updated_at`,
      [randomUUID(), h.eventId, PDF],
    );
    const first = await h.app.inject({ method: "GET", url });
    expect(first.statusCode).toBe(200);
    expect(first.headers["cache-control"]).toBe("public, no-cache");
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^"hb-\d+"$/);

    const again = await h.app.inject({ method: "GET", url, headers: { "if-none-match": etag } });
    expect(again.statusCode).toBe(304);
    expect(again.rawPayload.length).toBe(0);

    await h.pool.query(`UPDATE event_documents SET updated_at = '2026-12-02T00:00:00Z' WHERE event_id = $1`, [h.eventId]);
    const replaced = await h.app.inject({ method: "GET", url, headers: { "if-none-match": etag } });
    expect(replaced.statusCode).toBe(200);
    expect(replaced.headers.etag).not.toBe(etag);

    // Route lain tetap tidak di-cache.
    const ev = await h.app.inject({ method: "GET", url: "/events/samurai-dream-cup-ii-2027" });
    expect(ev.headers["cache-control"]).toBe("no-store");
  });

  it("menampilkan 46 kelas, 6 paket, dojo tanpa kode akses", async () => {
    const res = await h.app.inject({ method: "GET", url: "/events/samurai-dream-cup-ii-2027" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.categories.flatMap((c: any) => c.classes)).toHaveLength(46);
    expect(body.packages).toHaveLength(6);
    expect(body.payment_instructions).toContain("0059692771");
    expect(JSON.stringify(body)).not.toContain(h.dojo1.code);
    expect(body.period).toEqual({ open: true, pricingType: 1 });
  });

  it("stats: boleh di-cache publik; di bawah ambang tidak membocorkan angka", async () => {
    const res = await h.app.inject({ method: "GET", url: "/events/samurai-dream-cup-ii-2027/stats" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=60");
    const body = res.json();
    expect(body.visible).toBe(false);
    expect(body).not.toHaveProperty("athlete_count");
    expect(body).not.toHaveProperty("dojos");

    const missing = await h.app.inject({ method: "GET", url: "/events/tidak-ada/stats" });
    expect(missing.statusCode).toBe(404);
  });
});

describe("pendaftaran atlet", () => {
  it("atlet tidak butuh pernyataan; declarations_accepted_at tetap null sebelum bukti transfer", async () => {
    const a = await loginDojo(h);
    const res = await a.inject("POST", "/dojo/athletes", { ...athleteBody(h), declarations: undefined });
    expect(res.statusCode).toBe(201);
    const dr = await h.pool.query(`SELECT declarations_accepted_at FROM dojo_registrations WHERE id = $1`, [h.dojo1.registrationId]);
    expect(dr.rows[0].declarations_accepted_at).toBeNull();
    await a.inject("DELETE", `/dojo/athletes/${res.json().athlete.id}`, { version: 1 });
  });

  it("menolak harga/paket/timestamp dari klien", async () => {
    const a = await loginDojo(h);
    for (const extra of [{ pricing_package_id: h.ids.packages.EB3 }, { price: 1 }, { created_at: "2020-01-01T00:00:00Z" }]) {
      const res = await a.inject("POST", "/dojo/athletes", athleteBody(h, extra));
      expect(res.statusCode).toBe(400);
    }
  });

  it("Early Bird 1 kategori = PK01 300000", async () => {
    const a = await loginDojo(h);
    const res = await a.inject("POST", "/dojo/athletes", athleteBody(h));
    expect(res.statusCode).toBe(201);
    expect(res.json().athlete.package).toMatchObject({ id: h.ids.packages.EB1, fee: 300000, pricing_type: 1 });
    await a.inject("DELETE", `/dojo/athletes/${res.json().athlete.id}`, { version: 1 });
  });

  it("retry create idempoten (berurutan dan bersamaan), tidak reprice", async () => {
    const a = await loginDojo(h);
    const body = athleteBody(h, { full_name: "Idem" });
    const [r1, r2] = await Promise.all([a.inject("POST", "/dojo/athletes", body), a.inject("POST", "/dojo/athletes", body)]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 201]);
    await travel(a, "2027-01-05T00:00:00Z"); // periode Normal
    const r3 = await a.inject("POST", "/dojo/athletes", body);
    expect(r3.statusCode).toBe(200);
    expect(r3.json().athlete.package.fee).toBe(300000);
    expect(await count(`SELECT count(*) n FROM athletes WHERE id = $1`, [body.id])).toBe(1);
    expect(await count(`SELECT count(*) n FROM athlete_categories WHERE athlete_id = $1`, [body.id])).toBe(1);
    // UUID sama dari dojo lain = konflik.
    const b = await loginDojo(h, h.dojo2);
    expect((await b.inject("POST", "/dojo/athletes", body)).statusCode).toBe(409);
  });

  it("batas Early Bird eksklusif", async () => {
    const a = await loginDojo(h);
    await travel(a, "2026-12-31T16:59:59.999Z");
    expect((await a.inject("POST", "/dojo/athletes", athleteBody(h))).json().athlete.package.pricing_type).toBe(1);
    await travel(a, "2026-12-31T17:00:00.000Z");
    const n = await a.inject("POST", "/dojo/athletes", athleteBody(h));
    expect(n.json().athlete.package).toMatchObject({ pricing_type: 2, fee: 350000, includes_tshirt: false });
    expect(n.json().athlete.tshirt_size).toBeNull();
  });

  it("validasi kelayakan: Kickboxing <15, gender, disiplin ganda; kelas berat lebih tinggi boleh", async () => {
    const a = await loginDojo(h);
    const kb14 = athleteBody(h, {
      birth_date: "2012-06-01",
      categories: [{ event_category_id: h.ids.categories.KICKBOXING, event_class_id: h.ids.classes.KB1 }],
    });
    expect((await a.inject("POST", "/dojo/athletes", kb14)).json().code).toBe("CLASS_NOT_ELIGIBLE");
    const female = athleteBody(h, { gender: 2 });
    expect((await a.inject("POST", "/dojo/athletes", female)).json().code).toBe("CLASS_NOT_ELIGIBLE");
    const dup = athleteBody(h, {
      categories: [
        { event_category_id: h.ids.categories.KUMITE, event_class_id: h.ids.classes["14"] },
        { event_category_id: h.ids.categories.KUMITE, event_class_id: h.ids.classes["15"] },
      ],
    });
    expect((await a.inject("POST", "/dojo/athletes", dup)).json().code).toBe("DUPLICATE_DISCIPLINE");
    const wrongCat = athleteBody(h, { categories: [{ event_category_id: h.ids.categories.KATA, event_class_id: h.ids.classes["14"] }] });
    expect((await a.inject("POST", "/dojo/athletes", wrongCat)).json().code).toBe("INVALID_CLASS");
    const heavier = athleteBody(h, { weight: 55, categories: [{ event_category_id: h.ids.categories.KUMITE, event_class_id: h.ids.classes["16"] }] });
    expect((await a.inject("POST", "/dojo/athletes", heavier)).statusCode).toBe(201);
  });

  it("Kevin 3 disiplin = satu atlet, tiga kategori, PK03 600000", async () => {
    const a = await loginDojo(h);
    const res = await a.inject("POST", "/dojo/athletes", athleteBody(h, {
      full_name: "Kevin", birth_date: "2005-03-03", weight: 68,
      categories: [
        { event_category_id: h.ids.categories.KUMITE, event_class_id: h.ids.classes["15"] },
        { event_category_id: h.ids.categories.KATA, event_class_id: h.ids.classes.K3 },
        { event_category_id: h.ids.categories.KICKBOXING, event_class_id: h.ids.classes.KB8 },
      ],
    }));
    expect(res.statusCode).toBe(201);
    expect(res.json().athlete.package).toMatchObject({ id: h.ids.packages.EB3, fee: 600000 });
    expect(res.json().athlete.categories).toHaveLength(3);
  });
});

describe("bukti transfer & pernyataan", () => {
  function uploadBody(fields: Record<string, string>) {
    const { payload, contentType } = multipart(fields, { name: "bukti.pdf", data: PDF, type: "application/pdf" });
    return { payload, headers: { "content-type": contentType } };
  }

  it("upload bukti tidak butuh pernyataan", async () => {
    const a = await loginDojo(h);
    const reg = h.dojo1.registrationId;
    await h.pool.query(`UPDATE dojo_registrations SET declarations_accepted_at = NULL WHERE id = $1`, [reg]);
    const ok = uploadBody({ id: randomUUID() });
    const r = await a.inject("POST", "/dojo/payments", ok.payload, ok.headers);
    expect(r.statusCode).toBe(201);
    // Upload tidak menyentuh pernyataan.
    expect((await h.pool.query(`SELECT declarations_accepted_at FROM dojo_registrations WHERE id = $1`, [reg])).rows[0].declarations_accepted_at).toBeNull();
  });

  it("hapus bukti = soft delete: hilang di pelatih, tetap ada di panitia, tidak dihitung", async () => {
    const a = await loginDojo(h);
    const reg = h.dojo1.registrationId;
    const id = randomUUID();
    const up = uploadBody({ id });
    const posted = await a.inject("POST", "/dojo/payments", up.payload, up.headers);
    expect(posted.statusCode).toBe(201);
    // Nama tampilan (respons upload + daftar) sama dengan nama unduhan, bukan nama asli "bukti.pdf".
    const shown = posted.json().receipt.file_name;
    expect(shown).toMatch(/^bukti_transfer_Lion_Surabaya_\d{4}-\d{2}-\d{2}_\d{4}\.pdf$/);
    expect((await a.inject("GET", "/dojo/dashboard")).json().receipts.find((r: any) => r.id === id)?.file_name).toBe(shown);
    const own = await a.inject("GET", `/dojo/payments/${id}/content`);
    expect(own.headers["content-disposition"]).toContain(`filename="${shown}"`);
    // Nama asli tetap tersimpan di DB sebagai jejak.
    expect((await h.pool.query(`SELECT file_name FROM payments WHERE id = $1`, [id])).rows[0].file_name).toBe("bukti.pdf");

    expect((await a.inject("DELETE", `/dojo/payments/${id}`)).statusCode).toBe(200);
    // Klik ganda tetap sukses dan waktu hapus pertama tidak bergeser.
    const first = (await h.pool.query(`SELECT deleted_at FROM payments WHERE id = $1`, [id])).rows[0].deleted_at;
    expect(first).not.toBeNull();
    expect((await a.inject("DELETE", `/dojo/payments/${id}`)).statusCode).toBe(200);
    expect((await h.pool.query(`SELECT deleted_at FROM payments WHERE id = $1`, [id])).rows[0].deleted_at).toEqual(first);

    // File tidak dibuang dari database.
    expect(await count(`SELECT count(*) AS n FROM payments WHERE id = $1 AND file_data IS NOT NULL`, [id])).toBe(1);
    // Pelatih: tidak terlihat dan tidak bisa diunduh.
    const dash = (await a.inject("GET", "/dojo/dashboard")).json();
    expect(dash.receipts.some((r: any) => r.id === id)).toBe(false);
    expect((await a.inject("GET", `/dojo/payments/${id}/content`)).statusCode).toBe(404);

    // Panitia: tidak ditampilkan dan tidak dihitung, tapi file tetap tersimpan (masih bisa diunduh lewat id).
    const admin = await loginAdmin(h);
    const detail = (await admin.inject("GET", `/admin/dojo-registrations/${reg}`)).json();
    expect(detail.receipts.some((r: any) => r.id === id)).toBe(false);
    const dl = await admin.inject("GET", `/admin/payments/${id}/content`);
    expect(dl.statusCode).toBe(200);
    // Nama unduhan dari nama dojo + waktu upload, bukan nama file asli ("bukti.pdf").
    expect(dl.headers["content-disposition"]).toMatch(/^attachment; filename="bukti_transfer_Lion_Surabaya_\d{4}-\d{2}-\d{2}_\d{4}\.pdf"/);
    // Mode lihat: inline, tetap di-sandbox.
    const view = await admin.inject("GET", `/admin/payments/${id}/content?inline=1`);
    expect(view.headers["content-disposition"]).toMatch(/^inline;/);
    expect(view.headers["content-security-policy"]).toBe("sandbox; default-src 'none'");
    expect((await admin.inject("GET", `/admin/payments/${id}/content?inline=yes`)).statusCode).toBe(400);
    const live = await count(
      `SELECT count(*) AS n FROM payments WHERE dojo_registration_id = $1 AND deleted_at IS NULL`, [reg],
    );
    const row = (await admin.inject("GET", `/admin/events/${h.eventId}/dojos`)).json().dojos
      .find((d: any) => d.dojo_registration_id === reg);
    expect(row.receipts).toBe(live);
  });

  it("pernyataan: kotak sendiri, wajib ketiganya, mencatat waktu server", async () => {
    const a = await loginDojo(h);
    const reg = h.dojo1.registrationId;
    await h.pool.query(`UPDATE dojo_registrations SET declarations_accepted_at = NULL WHERE id = $1`, [reg]);

    const bad = await a.inject("POST", "/dojo/declarations", { ...DECL, handbook: false });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe("DECLARATIONS_REQUIRED");
    expect((await h.pool.query(`SELECT declarations_accepted_at FROM dojo_registrations WHERE id = $1`, [reg])).rows[0].declarations_accepted_at).toBeNull();

    const ok = await a.inject("POST", "/dojo/declarations", DECL);
    expect(ok.statusCode).toBe(200);
    expect((await h.pool.query(`SELECT declarations_accepted_at FROM dojo_registrations WHERE id = $1`, [reg])).rows[0].declarations_accepted_at.toISOString())
      .toBe("2026-12-28T03:30:00.000Z");
  });
});

describe("edit, upgrade, dan konkurensi", () => {
  async function createBudi(a: any) {
    const body = athleteBody(h, { full_name: `Budi ${randomUUID().slice(0, 4)}` });
    const res = await a.inject("POST", "/dojo/athletes", body);
    return res.json().athlete;
  }
  const kata = () => ({ event_category_id: h.ids.categories.KATA, event_class_id: h.ids.classes.K3 });
  const kumite = () => ({ event_category_id: h.ids.categories.KUMITE, event_class_id: h.ids.classes["14"] });
  const kb = () => ({ event_category_id: h.ids.categories.KICKBOXING, event_class_id: h.ids.classes.KB7 });

  it("tambah Kata di periode Normal: perlu konfirmasi, lalu PK01 -> PK05 (600000)", async () => {
    const a = await loginDojo(h);
    const budi = await createBudi(a);
    await travel(a, "2027-01-05T01:45:00Z");
    const patch = { version: budi.version, categories: [kumite(), kata()], declarations: DECL };
    const q = await a.inject("PATCH", `/dojo/athletes/${budi.id}`, patch);
    expect(q.statusCode).toBe(409);
    expect(q.json().code).toBe("QUOTE_REQUIRED");
    expect(q.json().details.quote).toMatchObject({ previous_fee: 300000, new_fee: 600000, difference: 300000, normal_reprice_warning: true });
    const ok = await a.inject("PATCH", `/dojo/athletes/${budi.id}`, { ...patch, confirmed_fee: 600000 });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().athlete.package.id).toBe(h.ids.packages.N2);
    expect(ok.json().athlete.version).toBe(budi.version + 1);
  });

  it("upgrade berurutan Dec 25 -> Dec 28 -> Jan 5: 300000 -> 500000 -> 750000", async () => {
    const a = await loginDojo(h);
    await travel(a, "2026-12-25T02:00:00Z");
    const budi = await createBudi(a);
    await travel(a, "2026-12-28T02:00:00Z");
    const s1 = await a.inject("PATCH", `/dojo/athletes/${budi.id}`, {
      version: 1, categories: [kumite(), kata()], declarations: DECL, confirmed_fee: 500000,
    });
    expect(s1.json().quote).toMatchObject({ new_fee: 500000, difference: 200000 });
    await travel(a, "2027-01-05T02:00:00Z");
    const s2 = await a.inject("PATCH", `/dojo/athletes/${budi.id}`, {
      version: 2, categories: [kumite(), kata(), kb()], declarations: DECL, confirmed_fee: 750000,
    });
    expect(s2.json().quote).toMatchObject({ previous_fee: 500000, new_fee: 750000, difference: 250000 });
  });

  it("edit berat/nama di Normal mempertahankan Early Bird tanpa konfirmasi", async () => {
    const a = await loginDojo(h);
    const budi = await createBudi(a);
    await travel(a, "2027-01-05T00:00:00Z");
    const res = await a.inject("PATCH", `/dojo/athletes/${budi.id}`, { version: 1, weight: 57.5, declarations: DECL });
    expect(res.statusCode).toBe(200);
    expect(res.json().athlete.package.id).toBe(h.ids.packages.EB1);
    expect(res.json().athlete.weight).toBe(57.5);
  });

  it("hapus satu disiplin mempertahankan tier (proposed): EB2 -> EB1", async () => {
    const a = await loginDojo(h);
    const created = (await a.inject("POST", "/dojo/athletes", athleteBody(h, { categories: [kumite(), kata()] }))).json().athlete;
    await travel(a, "2027-01-05T00:00:00Z");
    const res = await a.inject("PATCH", `/dojo/athletes/${created.id}`, {
      version: 1, categories: [kumite()], declarations: DECL, confirmed_fee: 300000,
    });
    expect(res.json().athlete.package.id).toBe(h.ids.packages.EB1);
  });

  it("quote basi di cutoff ditolak 409", async () => {
    const a = await loginDojo(h);
    const budi = await createBudi(a);
    await travel(a, "2026-12-31T16:59:00Z");
    const q = await a.inject("POST", `/dojo/athletes/${budi.id}/quote`, { version: 1, categories: [kumite(), kata()] });
    expect(q.json().quote.new_fee).toBe(500000);
    await travel(a, "2026-12-31T17:00:00Z");
    const res = await a.inject("PATCH", `/dojo/athletes/${budi.id}`, {
      version: 1, categories: [kumite(), kata()], declarations: DECL, confirmed_fee: 500000,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("QUOTE_CHANGED");
    expect(res.json().details.quote.new_fee).toBe(600000);
  });

  it("dua tab edit versi sama: satu sukses, satu 409", async () => {
    const a = await loginDojo(h);
    const budi = await createBudi(a);
    const [x, y] = await Promise.all([
      a.inject("PATCH", `/dojo/athletes/${budi.id}`, { version: 1, weight: 60, declarations: DECL }),
      a.inject("PATCH", `/dojo/athletes/${budi.id}`, { version: 1, weight: 61, declarations: DECL }),
    ]);
    expect([x.statusCode, y.statusCode].sort()).toEqual([200, 409]);
  });

  it("gagal di tengah repricing -> seluruh transaksi rollback", async () => {
    const a = await loginDojo(h);
    const budi = await createBudi(a);
    h.hooks.afterCategoriesWritten = async () => { throw new Error("fault injeksi test"); };
    const res = await a.inject("PATCH", `/dojo/athletes/${budi.id}`, {
      version: 1, categories: [kumite(), kata()], declarations: DECL, confirmed_fee: 500000,
    });
    expect(res.statusCode).toBe(500);
    expect(await count(`SELECT count(*) n FROM athlete_categories WHERE athlete_id = $1`, [budi.id])).toBe(1);
    const row = (await h.pool.query(`SELECT pricing_package_id, version FROM athletes WHERE id = $1`, [budi.id])).rows[0];
    expect(row).toEqual({ pricing_package_id: h.ids.packages.EB1, version: 1 });
  });

  it("update menjaga created_at dan memperbarui updated_at", async () => {
    const a = await loginDojo(h);
    const budi = await createBudi(a);
    const before = (await h.pool.query(`SELECT created_at, updated_at FROM athletes WHERE id = $1`, [budi.id])).rows[0];
    await new Promise((r) => setTimeout(r, 20));
    await h.pool.query(`UPDATE athletes SET created_at = '2000-01-01', weight = 56 WHERE id = $1`, [budi.id]);
    const after = (await h.pool.query(`SELECT created_at, updated_at FROM athletes WHERE id = $1`, [budi.id])).rows[0];
    expect(after.created_at).toEqual(before.created_at);
    expect(after.updated_at.getTime()).toBeGreaterThan(before.updated_at.getTime());
  });

  it("package tidak bisa NULL di database", async () => {
    await expect(h.pool.query(`UPDATE athletes SET pricing_package_id = NULL`)).rejects.toThrow();
  });

  it("setelah tutup: mutasi ditolak, dashboard tetap bisa dibaca", async () => {
    const a = await loginDojo(h);
    const budi = await createBudi(a);
    await travel(a, "2027-01-15T17:00:00Z");
    expect((await a.inject("POST", "/dojo/athletes", athleteBody(h))).json().code).toBe("REGISTRATION_CLOSED");
    expect((await a.inject("PATCH", `/dojo/athletes/${budi.id}`, { version: 1, weight: 50, declarations: DECL })).statusCode).toBe(403);
    expect((await a.inject("DELETE", `/dojo/athletes/${budi.id}`, { version: 1, declarations: DECL })).statusCode).toBe(403);
    const dash = await a.inject("GET", "/dojo/dashboard");
    expect(dash.statusCode).toBe(200);
    expect(dash.json().event.period).toEqual({ open: false, reason: "CLOSED" });
  });

  it("dashboard: total biaya = jumlah paket, akses lintas dojo ditolak", async () => {
    const a = await loginDojo(h);
    const budi = await createBudi(a);
    const dash = (await a.inject("GET", "/dojo/dashboard")).json();
    const sum = dash.athletes.reduce((s: number, x: any) => s + x.package.fee, 0);
    expect(dash.totals.registration_fee).toBe(sum);
    expect(dash.totals.athletes).toBe(dash.athletes.length);
    const b = await loginDojo(h, h.dojo2);
    expect((await b.inject("PATCH", `/dojo/athletes/${budi.id}`, { version: 1, weight: 50, declarations: DECL })).statusCode).toBe(404);
    expect((await b.inject("GET", "/dojo/dashboard")).json().athletes.some((x: any) => x.id === budi.id)).toBe(false);
  });

  it("Excel panitia: sheet pertama Daftar Peserta, sheet lain tetap ada; pelatih ditolak", async () => {
    const a = await loginDojo(h);
    const budi = await createBudi(a);
    const url = `/admin/events/${h.eventId}/report.xlsx`;
    const res = await (await loginAdmin(h)).inject("GET", url);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.rawPayload);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Daftar Peserta", "Atlet", "Kelas", "Dojo"]);
    const names: unknown[] = [];
    wb.getWorksheet("Daftar Peserta")!.eachRow((r) => names.push(r.getCell(2).value));
    expect(names).toContain(budi.full_name);
    expect([401, 403]).toContain((await a.inject("GET", url)).statusCode);
  });

  it("Excel per dojo: hanya atlet dojo itu, sheet punya filter Excel; dojo asing 404", async () => {
    const budi = await createBudi(await loginDojo(h));
    const musashi = await loginDojo(h, h.dojo2);
    const other = (await musashi.inject("POST", "/dojo/athletes", athleteBody(h, { full_name: `Sato ${randomUUID().slice(0, 4)}` }))).json().athlete;
    const admin = await loginAdmin(h);
    const base = `/admin/events/${h.eventId}/report.xlsx`;

    const res = await admin.inject("GET", `${base}?dojo_registration_id=${h.dojo1.registrationId}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toContain("-D01.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.rawPayload);
    const col = (sheet: string, c: number) => {
      const v: unknown[] = [];
      wb.getWorksheet(sheet)!.eachRow((r) => v.push(r.getCell(c).value));
      return v;
    };
    expect(col("Daftar Peserta", 2)).toContain(budi.full_name);
    expect(col("Daftar Peserta", 2)).not.toContain(other.full_name);
    expect(col("Atlet", 3)).not.toContain(other.full_name);
    expect(new Set(col("Atlet", 1).slice(1))).toEqual(new Set(["Lion Surabaya"]));
    expect(col("Dojo", 2).slice(1)).toEqual(["Lion Surabaya"]);
    expect(wb.getWorksheet("Atlet")!.autoFilter).toBeTruthy();

    // File lengkap tetap berisi semua dojo.
    const all = new ExcelJS.Workbook();
    await all.xlsx.load((await admin.inject("GET", base)).rawPayload);
    const allNames: unknown[] = [];
    all.getWorksheet("Atlet")!.eachRow((r) => allNames.push(r.getCell(3).value));
    expect(allNames).toEqual(expect.arrayContaining([budi.full_name, other.full_name]));

    expect((await admin.inject("GET", `${base}?dojo_registration_id=${randomUUID()}`)).statusCode).toBe(404);
  });
});

describe("migrasi", () => {
  test("dua pod migrasi bersamaan di database kosong: keduanya sukses, skema dibuat sekali", async () => {
    // Meniru initContainer dua replika yang start bersamaan: masing-masing punya pool sendiri.
    const url = await createTestDatabase();
    const pods = [createPool(url), createPool(url)];
    try {
      const results = await Promise.all(pods.map((p) => runMigrations(p)));
      expect(results.sort()).toEqual(["applied", "skipped"]);
      const { rows } = await pods[0].query(
        `SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'payments' AND column_name = 'deleted_at'`,
      );
      expect(rows[0].n).toBe(1);
      expect(await runMigrations(pods[1])).toBe("skipped");
    } finally {
      await Promise.all(pods.map((p) => p.end()));
    }
  });
});
