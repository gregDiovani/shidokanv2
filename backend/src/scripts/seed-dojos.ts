import { closeSync, openSync, readFileSync, unlinkSync, writeSync } from "node:fs";
import { withTransaction } from "../config/db";
import { makeAccessCode } from "../lib/access-code";
import { OFFICIAL_DOJOS, seedOfficialDojos, type DojoContact } from "../db/dojo-data";
import { arg, openVerifiedPool, runScript } from "./_common";

// Dojo resmi (Technical Handbook) + pendaftarannya ke event. Aman untuk semua environment dan boleh diulang.
// Contoh production:
//   npm run db:seed-dojos -- --out=C:\rahasia\kode-akses.csv [--contacts=C:\rahasia\kontak-dojo.csv] --confirm-db=shidokan_prod

const EVENT_SLUG = "samurai-dream-cup-ii-2027";

/** CSV sederhana: header dojo_code,city,coach_name,phone; nilai tidak boleh mengandung koma. */
function readContacts(path: string): Map<string, DojoContact> {
  const lines = readFileSync(path, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const header = lines.shift()?.split(",").map((h) => h.trim().toLowerCase());
  if (header?.join(",") !== "dojo_code,city,coach_name,phone") {
    throw new Error("Header file kontak harus: dojo_code,city,coach_name,phone");
  }
  const known = new Set(OFFICIAL_DOJOS.map(([c]) => c));
  const map = new Map<string, DojoContact>();
  lines.forEach((line, i) => {
    const [code, city, coach_name, phone, ...rest] = line.split(",").map((v) => v.trim());
    const row = i + 2;
    if (rest.length) throw new Error(`Baris ${row}: terlalu banyak kolom (jangan pakai koma di dalam nilai)`);
    if (!known.has(code)) throw new Error(`Baris ${row}: dojo_code ${code} tidak ada di daftar resmi`);
    if (!city || !coach_name || !phone) throw new Error(`Baris ${row}: city, coach_name, dan phone wajib diisi`);
    if (city.length > 100 || coach_name.length > 150 || phone.length > 30) throw new Error(`Baris ${row}: nilai terlalu panjang`);
    map.set(code, { city, coach_name, phone });
  });
  return map;
}

runScript(async () => {
  const { env, pool } = await openVerifiedPool();
  const local = env.APP_ENV === "local" || env.APP_ENV === "test";
  const outPath = arg("out");
  const contactsPath = arg("contacts");

  // Kode akses staging/production hanya ditulis ke file, tidak ke console/log PM2.
  if (!local && !outPath) {
    await pool.end();
    throw new Error("--out=<path file CSV> wajib di staging/production untuk menyimpan kode akses");
  }
  const contacts = contactsPath ? readContacts(contactsPath) : undefined;

  const eventId = (await pool.query(`SELECT id FROM events WHERE slug = $1`, [EVENT_SLUG])).rows[0]?.id;
  if (!eventId) {
    await pool.end();
    throw new Error("Event belum ada, jalankan seed master dulu");
  }

  // File dibuka sebelum transaksi ('wx' = gagal bila sudah ada) supaya kode tidak hilang karena path salah.
  const fd = outPath ? openSync(outPath, "wx") : null;
  let ok = false;
  try {
    const results = await withTransaction(pool, (c) => seedOfficialDojos(c, eventId, {
      contacts,
      // Local memakai kode mudah diingat; selain itu acak.
      accessCodeFor: (code, name) => (local ? `DEMO-${code}` : makeAccessCode(code, name, EVENT_SLUG)),
    }));

    const fresh = results.filter((r) => r.accessCode);
    if (fd !== null) {
      writeSync(fd, "dojo_code,nama_dojo,kode_akses\n");
      for (const r of fresh) writeSync(fd, `${r.code},${r.name},${r.accessCode}\n`);
    }

    console.log(`Dojo baru: ${results.filter((r) => r.dojoCreated).length}, sudah ada: ${results.filter((r) => !r.dojoCreated).length}`);
    console.log(`Pendaftaran event baru: ${fresh.length}`);
    if (local) {
      for (const r of fresh) console.log(`  ${r.code} ${r.name}: ${r.accessCode}`);
    } else if (fresh.length) {
      console.log(`Kode akses ditulis ke ${outPath}. Bagikan lewat jalur pribadi lalu hapus file ini.`);
    } else {
      console.log("Tidak ada kode akses baru (semua dojo sudah terdaftar). Untuk kode baru pakai Reset kode di panel panitia.");
    }
    const missing = results.filter((r) => r.contactMissing).map((r) => r.code);
    if (missing.length) console.log(`Kontak pelatih belum diisi (${missing.length}): ${missing.join(", ")} -> jalankan ulang dengan --contacts=`);
    ok = true;
  } finally {
    if (fd !== null) closeSync(fd);
    // Transaksi gagal = tidak ada kode tersimpan; file kosong dihapus agar seed bisa diulang dengan path yang sama.
    if (!ok && outPath) unlinkSync(outPath);
    await pool.end();
  }
});
