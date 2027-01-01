import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { withTransaction } from "../../config/db";
import type { AppDeps } from "../../types";
import type { DojoSession } from "../../lib/session";
import { AppError, badRequest, conflict, notFound } from "../../lib/errors";
import {
  ageOn, currentPeriod, decidePricingType, isClassEligible, isValidDateString,
  PRICING_TYPE, type PricingType,
} from "../../lib/domain";

/**
 * Service roster atlet milik satu dojo (dipanggil dari dojo.route.ts):
 * - POST   /athletes            -> create()
 * - PATCH  /athletes/:id        -> update()
 * - POST   /athletes/:id/quote  -> update(..., dryRun = true)  (pratinjau biaya, tidak menulis)
 * - DELETE /athletes/:id        -> remove()
 * - POST   /declarations        -> acceptDeclarations()
 *
 * Semua mutasi jalan di dalam satu transaksi dan selalu mengunci event + pendaftaran dojo
 * lebih dulu, supaya dua request bersamaan dari dojo yang sama tidak saling timpa.
 */

/** Satu pilihan disiplin + kelas. Satu atlet boleh 1–3 disiplin, satu kelas per disiplin. */
export interface CategoryInput { event_category_id: string; event_class_id: string }

/** Tiga centang pernyataan pelatih; semuanya harus true. */
export interface Declarations { documents: boolean; handbook: boolean; data_accuracy: boolean }

/**
 * Data atlet yang bisa diisi dojo.
 * - birth_date: "YYYY-MM-DD"
 * - gender: angka sesuai konstanta GENDER di lib/domain
 * - tshirt_size: hanya disimpan kalau paket harganya termasuk kaos (includes_tshirt)
 */
export interface AthleteFields {
  full_name: string;
  birth_date: string;
  gender: number;
  weight: number;
  kta_number?: string | null;
  tshirt_size?: string | null;
  categories: CategoryInput[];
}

/**
 * Body untuk create.
 * - id: UUID dibuat di sisi klien, sekaligus kunci idempoten (retry aman, tidak dobel).
 * - confirmed_fee: biaya yang sudah dilihat user; kalau beda dengan harga sekarang -> 409 QUOTE_CHANGED.
 */
export interface CreateAthleteInput extends AthleteFields {
  id: string;
  declarations?: Declarations;
  confirmed_fee?: number;
}

/**
 * Body untuk update/quote. Semua field atlet opsional: yang tidak dikirim memakai nilai lama.
 * - version: versi atlet yang terakhir dimuat klien (optimistic lock); beda -> 409 STALE_VERSION.
 * - confirmed_fee: wajib sama dengan new_fee dari quote kalau paket harga berubah.
 */
export interface UpdateAthleteInput extends Partial<AthleteFields> {
  version: number;
  declarations?: Declarations;
  confirmed_fee?: number;
}

/** Hasil lockEventAndDojo: data jadwal event + waktu server yang dibaca setelah lock. */
interface LockedContext {
  event: {
    id: string; registration_start: Date; registration_end: Date; early_bird_end: Date; age_reference_date: string;
  };
  now: Date;
}

/** Satu baris event_pricing_packages: harga untuk kombinasi (tipe harga, jumlah disiplin). */
interface PackageRow { id: string; pricing_type: PricingType; category_count: number; price: number; includes_tshirt: boolean }

/**
 * Pastikan ketiga pernyataan dicentang.
 * Keluaran: tidak mengembalikan apa-apa kalau lolos; kalau tidak -> 400 DECLARATIONS_REQUIRED.
 */
export function assertDeclarations(d: Declarations | undefined) {
  // Ketiga pernyataan wajib true saat dojo mengunggah bukti transfer.
  if (!d || d.documents !== true || d.handbook !== true || d.data_accuracy !== true) {
    throw badRequest("DECLARATIONS_REQUIRED", "Ketiga pernyataan wajib disetujui");
  }
}

/**
 * Kunci event (FOR SHARE) lalu pendaftaran dojo (FOR UPDATE) di transaksi yang sedang jalan.
 * Urutan lock selalu sama supaya tidak deadlock; waktu dibaca setelah lock supaya
 * keputusan buka/tutup dan Early Bird memakai jam yang konsisten.
 *
 * Keluaran: { event, now }.
 * Error: 404 kalau event tidak aktif/tidak ada, atau akses dojo dimatikan (access_enabled = false).
 */
async function lockEventAndDojo(deps: AppDeps, client: PoolClient, s: DojoSession): Promise<LockedContext> {
  const eventResult = await client.query(
    `SELECT id, registration_start, registration_end, early_bird_end, age_reference_date, is_active
       FROM events WHERE id = $1 FOR SHARE`,
    [s.event_id],
  );
  const event = eventResult.rows[0];
  if (!event || !event.is_active) throw notFound("Event tidak ditemukan");
  const dojoRegResult = await client.query(
    `SELECT id FROM dojo_registrations WHERE id = $1 AND event_id = $2 AND access_enabled FOR UPDATE`,
    [s.dojo_registration_id, s.event_id],
  );
  const dojoReg = dojoRegResult.rows[0];
  if (!dojoReg) throw notFound("Pendaftaran dojo tidak ditemukan");
  const now = await deps.clock.now(client);
  return { event, now };
}

/**
 * Cek pendaftaran sedang dibuka dan tentukan tipe harga periode sekarang.
 * Keluaran: PRICING_TYPE.EARLY_BIRD (sebelum early_bird_end) atau PRICING_TYPE.NORMAL.
 * Error: 403 REGISTRATION_NOT_OPEN (belum mulai) / REGISTRATION_CLOSED (sudah lewat).
 * Juga dipakai sebagai "penjaga" saja (hasilnya diabaikan) di remove() dan acceptDeclarations().
 */
function openPricingType(ctx: LockedContext): PricingType {
  const period = currentPeriod(ctx.event, ctx.now);
  if (!period.open) {
    throw new AppError(403, period.reason === "CLOSED" ? "REGISTRATION_CLOSED" : "REGISTRATION_NOT_OPEN",
      period.reason === "CLOSED" ? "Pendaftaran sudah ditutup" : "Pendaftaran belum dibuka");
  }
  return period.pricingType;
}

/**
 * Validasi pilihan disiplin/kelas atlet. Tidak mengembalikan apa-apa kalau lolos.
 * Aturan:
 * - jumlah 1–3 disiplin                       -> 400 INVALID_CATEGORY_COUNT
 * - satu disiplin tidak boleh dua kali         -> 400 DUPLICATE_DISCIPLINE
 * - kelas harus milik disiplin & event ini     -> 400 INVALID_CLASS
 * - kelas aktif dan cocok usia + gender atlet  -> 400 CLASS_NOT_ELIGIBLE (detail: event_class_id, age)
 * Usia dihitung pada age_reference_date event, bukan hari ini. Berat badan tidak dicek.
 */
async function validateCategories(
  client: PoolClient, eventId: string, fields: Pick<AthleteFields, "birth_date" | "gender" | "categories">,
  ageReferenceDate: string,
) {
  const cats = fields.categories;
  if (cats.length < 1 || cats.length > 3) {
    throw badRequest("INVALID_CATEGORY_COUNT", "Pilih 1 sampai 3 disiplin");
  }
  const ids = cats.map((c) => c.event_category_id);
  if (new Set(ids).size !== ids.length) {
    throw badRequest("DUPLICATE_DISCIPLINE", "Satu disiplin hanya boleh satu kelas");
  }
  const { rows } = await client.query(
    `SELECT k.id, k.event_category_id, k.gender, k.min_age, k.max_age, k.is_active AND c.is_active AS is_active
       FROM event_classes k JOIN event_categories c ON c.id = k.event_category_id
      WHERE c.event_id = $1 AND k.id = ANY($2::uuid[])`,
    [eventId, cats.map((c) => c.event_class_id)],
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const age = ageOn(fields.birth_date, ageReferenceDate);
  for (const c of cats) {
    const cls = byId.get(c.event_class_id);
    if (!cls || cls.event_category_id !== c.event_category_id) {
      throw badRequest("INVALID_CLASS", "Kelas tidak sesuai disiplin/event");
    }
    if (!isClassEligible(cls, age, fields.gender)) {
      throw badRequest("CLASS_NOT_ELIGIBLE", "Kelas tidak sesuai usia/gender atlet", { event_class_id: c.event_class_id, age });
    }
  }
}

/**
 * Ambil paket harga untuk (event, tipe harga, jumlah disiplin).
 * Keluaran: PackageRow (id paket, harga, apakah termasuk kaos).
 * Error: 500 PACKAGE_MISSING kalau admin belum mengisi paket untuk kombinasi itu.
 */
async function findPackage(client: PoolClient, eventId: string, type: PricingType, count: number): Promise<PackageRow> {
  const { rows } = await client.query<PackageRow>(
    `SELECT id, pricing_type, category_count, price, includes_tshirt
       FROM event_pricing_packages WHERE event_id = $1 AND pricing_type = $2 AND category_count = $3`,
    [eventId, type, count],
  );
  const pricingPackage = rows[0];
  if (!pricingPackage) throw new AppError(500, "PACKAGE_MISSING", "Paket harga event belum lengkap");
  return pricingPackage;
}

/** Nama atlet disimpan huruf kapital dengan spasi dirapikan, supaya seragam di daftar, Excel, dan bagan. */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleUpperCase("id-ID");
}

/**
 * Rapikan & validasi field dasar. Mengubah input di tempat (nama dinormalisasi).
 * Hanya mengecek field yang dikirim, jadi aman untuk update parsial.
 * Error: 400 INVALID_NAME (nama kosong) / INVALID_BIRTH_DATE (bukan YYYY-MM-DD yang valid).
 */
function validateBasicFields(f: Partial<AthleteFields>) {
  if (f.full_name !== undefined) {
    f.full_name = normalizeName(f.full_name);
    if (!f.full_name) throw badRequest("INVALID_NAME", "Nama lengkap wajib diisi");
  }
  if (f.birth_date !== undefined && !isValidDateString(f.birth_date)) {
    throw badRequest("INVALID_BIRTH_DATE", "Tanggal lahir tidak valid");
  }
}

/**
 * Naikkan version pendaftaran dojo setiap roster berubah (tambah/ubah/hapus atlet),
 * sebagai penanda bahwa isi roster sudah berubah (version ini ikut dikirim di data roster).
 */
async function bumpRegistration(client: PoolClient, s: DojoSession) {
  // Pernyataan pelatih dicatat saat unggah bukti transfer (PaymentService), bukan di mutasi roster.
  await client.query(`UPDATE dojo_registrations SET version = version + 1 WHERE id = $1`, [s.dojo_registration_id]);
}

interface LoadedAthlete {
  [key: string]: any;
  categories: { id: string; event_category_id: string; event_class_id: string }[];
}

/**
 * Baca satu atlet lengkap: semua kolom tabel athletes + info paketnya
 * (pricing_type, price, category_count, includes_tshirt) + daftar kategorinya.
 * Keluaran: objek mentah dari DB, atau null kalau id tidak ada. Tidak memfilter per dojo.
 */
async function loadAthlete(client: PoolClient, id: string): Promise<LoadedAthlete | null> {
  const athleteResult = await client.query(
    `SELECT a.*, p.pricing_type, p.price, p.category_count, p.includes_tshirt
       FROM athletes a JOIN event_pricing_packages p ON p.id = a.pricing_package_id
      WHERE a.id = $1`,
    [id],
  );
  const athleteRow = athleteResult.rows[0];
  if (!athleteRow) return null;
  const categoryResult = await client.query(
    `SELECT id, event_category_id, event_class_id FROM athlete_categories WHERE athlete_id = $1`,
    [id],
  );
  return { ...athleteRow, categories: categoryResult.rows as { id: string; event_category_id: string; event_class_id: string }[] };
}

/**
 * Ubah hasil loadAthlete jadi bentuk yang dikirim ke klien (field `athlete` di response).
 * Contoh keluaran:
 * {
 *   id, full_name, birth_date, gender, weight, kta_number, tshirt_size,
 *   version,                 // kirim balik saat update/hapus
 *   created_at, updated_at,
 *   package: { id, pricing_type, category_count, fee, includes_tshirt },
 *   categories: [{ id, event_category_id, event_class_id }]
 * }
 */
function athleteView(a: any) {
  return {
    id: a.id,
    full_name: a.full_name,
    birth_date: a.birth_date,
    gender: a.gender,
    weight: a.weight,
    kta_number: a.kta_number,
    tshirt_size: a.tshirt_size,
    version: a.version,
    created_at: a.created_at,
    updated_at: a.updated_at,
    package: {
      id: a.pricing_package_id,
      pricing_type: a.pricing_type,
      category_count: a.category_count,
      fee: a.price,
      includes_tshirt: a.includes_tshirt,
    },
    categories: a.categories.map((c: any) => ({
      id: c.id, event_category_id: c.event_category_id, event_class_id: c.event_class_id,
    })),
  };
}

export class AthleteService {
  constructor(private deps: AppDeps) {}

  /**
   * Daftarkan atlet baru ke roster dojo.
   * Alur: validasi field -> lock -> cek idempoten -> cek periode buka -> validasi kelas
   *       -> cari paket harga periode sekarang -> cek confirmed_fee -> simpan atlet + kategori.
   *
   * Keluaran:
   * - { replayed: false, athlete }  atlet baru tersimpan (route membalas 201)
   * - { replayed: true,  athlete }  id sudah pernah dibuat dengan data yang sama; hasil lama
   *                                 dikembalikan tanpa hitung ulang harga (route membalas 200)
   * `athlete` berbentuk athleteView.
   *
   * Error: 409 IDEMPOTENCY_CONFLICT (id dipakai data lain), 409 QUOTE_CHANGED (detail.quote berisi
   * new_fee), 403 pendaftaran tutup, 400 validasi, 404 event/dojo.
   */
  async create(s: DojoSession, input: CreateAthleteInput) {
    validateBasicFields(input);
    return withTransaction(this.deps.pool, async (client) => {
      const ctx = await lockEventAndDojo(this.deps, client, s);

      // Idempoten: retry create yang sudah commit mengembalikan hasil asli tanpa reprice.
      const existing = await loadAthlete(client, input.id);
      if (existing) {
        const sameIntent = existing.dojo_registration_id === s.dojo_registration_id &&
          existing.full_name === input.full_name && existing.birth_date === input.birth_date &&
          existing.gender === input.gender;
        if (!sameIntent) throw conflict("IDEMPOTENCY_CONFLICT", "ID pendaftaran sudah dipakai untuk data lain");
        return { replayed: true, athlete: athleteView(existing) };
      }

      const currentType = openPricingType(ctx);
      await validateCategories(client, ctx.event.id, input, ctx.event.age_reference_date);
      const pkg = await findPackage(client, ctx.event.id, currentType, input.categories.length);
      if (input.confirmed_fee !== undefined && input.confirmed_fee !== pkg.price) {
        throw conflict("QUOTE_CHANGED", "Biaya berubah, konfirmasi ulang", {
          quote: { previous_fee: null, new_fee: pkg.price, difference: null, pricing_type: pkg.pricing_type },
        });
      }

      await client.query(
        `INSERT INTO athletes (id, event_id, dojo_registration_id, full_name, birth_date, gender, weight,
                               kta_number, tshirt_size, pricing_package_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [input.id, ctx.event.id, s.dojo_registration_id, input.full_name, input.birth_date, input.gender,
          input.weight, input.kta_number ?? null, pkg.includes_tshirt ? input.tshirt_size ?? null : null, pkg.id],
      );
      for (const c of input.categories) {
        await client.query(
          `INSERT INTO athlete_categories (id, athlete_id, event_category_id, event_class_id) VALUES ($1,$2,$3,$4)`,
          [randomUUID(), input.id, c.event_category_id, c.event_class_id],
        );
      }
      await bumpRegistration(client, s);
      return { replayed: false, athlete: athleteView(await loadAthlete(client, input.id)) };
    });
  }

  /**
   * Hitung paket baru; dipakai untuk quote (dryRun) dan update.
   * Quote tidak menulis apa pun.
   *
   * Alur: lock -> cek atlet milik dojo ini & version cocok -> gabung input dengan data lama
   *       -> validasi ulang semua kelas -> tentukan tipe harga (decidePricingType) -> cari paket.
   * Aturan tipe harga: kalau ada disiplin BARU, seluruh paket ikut periode sekarang
   * (bisa naik dari Early Bird ke Normal); kalau hanya ganti kelas/mengurangi, tipe lama dipertahankan.
   *
   * Objek `quote`:
   * - previous_package_id, previous_fee : paket & harga sebelum perubahan
   * - new_package_id, new_fee           : paket & harga setelah perubahan
   * - difference                        : new_fee - previous_fee (bisa negatif)
   * - pricing_type, category_count      : tipe harga & jumlah disiplin paket baru
   * - package_changed                   : true kalau paket berganti -> butuh confirmed_fee
   * - normal_reprice_warning            : true kalau turun dari Early Bird ke Normal (tampilkan peringatan)
   *
   * Keluaran:
   * - dryRun = true  -> { quote }
   * - dryRun = false -> { quote, athlete }  (athlete berbentuk athleteView, version sudah +1)
   *
   * Error: 404 atlet tidak ada / bukan milik dojo, 409 STALE_VERSION, 409 QUOTE_REQUIRED (paket berubah
   * tapi confirmed_fee tidak dikirim), 409 QUOTE_CHANGED (confirmed_fee beda), 403 pendaftaran tutup, 400 validasi.
   * Kedua 409 quote membawa detail.quote supaya klien bisa langsung minta konfirmasi user.
   */
  async update(s: DojoSession, athleteId: string, input: UpdateAthleteInput, dryRun = false) {
    validateBasicFields(input);
    return withTransaction(this.deps.pool, async (client) => {
      const ctx = await lockEventAndDojo(this.deps, client, s);
      const lock = await client.query(
        `SELECT id, version FROM athletes WHERE id = $1 AND dojo_registration_id = $2 FOR UPDATE`,
        [athleteId, s.dojo_registration_id],
      );
      const lockedAthlete = lock.rows[0];
      if (!lockedAthlete) throw notFound("Atlet tidak ditemukan");
      if (lockedAthlete.version !== input.version) {
        throw conflict("STALE_VERSION", "Data atlet sudah berubah, muat ulang sebelum menyimpan");
      }
      const currentType = openPricingType(ctx);
      const old = (await loadAthlete(client, athleteId))!;

      const merged = {
        full_name: input.full_name ?? old.full_name,
        birth_date: input.birth_date ?? old.birth_date,
        gender: input.gender ?? old.gender,
        weight: input.weight ?? old.weight,
        kta_number: input.kta_number !== undefined ? input.kta_number : old.kta_number,
        tshirt_size: input.tshirt_size !== undefined ? input.tshirt_size : old.tshirt_size,
        categories: input.categories ??
          old.categories.map((c) => ({ event_category_id: c.event_category_id, event_class_id: c.event_class_id })),
      };
      // Validasi ulang semua kelas: perubahan tanggal lahir/gender bisa membuat kelas lama tidak layak.
      await validateCategories(client, ctx.event.id, merged, ctx.event.age_reference_date);

      const newType = decidePricingType(
        old.categories.map((c) => c.event_category_id), old.pricing_type,
        merged.categories.map((c) => c.event_category_id), currentType,
      );
      const pkg = await findPackage(client, ctx.event.id, newType, merged.categories.length);
      const quote = {
        previous_package_id: old.pricing_package_id,
        previous_fee: old.price,
        new_package_id: pkg.id,
        new_fee: pkg.price,
        // Selisih biaya, bukan saldo/tagihan.
        difference: pkg.price - old.price,
        pricing_type: pkg.pricing_type,
        category_count: pkg.category_count,
        package_changed: pkg.id !== old.pricing_package_id,
        normal_reprice_warning: pkg.pricing_type === PRICING_TYPE.NORMAL && old.pricing_type === PRICING_TYPE.EARLY_BIRD,
      };
      if (dryRun) return { quote };

      if (quote.package_changed && input.confirmed_fee !== pkg.price) {
        throw conflict(input.confirmed_fee === undefined ? "QUOTE_REQUIRED" : "QUOTE_CHANGED",
          "Perubahan biaya perlu dikonfirmasi", { quote });
      }

      const newIds = new Set(merged.categories.map((c) => c.event_category_id));
      for (const c of old.categories) {
        if (!newIds.has(c.event_category_id)) {
          await client.query(`DELETE FROM athlete_categories WHERE id = $1`, [c.id]);
        }
      }
      for (const c of merged.categories) {
        const prev = old.categories.find((o) => o.event_category_id === c.event_category_id);
        if (!prev) {
          await client.query(
            `INSERT INTO athlete_categories (id, athlete_id, event_category_id, event_class_id) VALUES ($1,$2,$3,$4)`,
            [randomUUID(), athleteId, c.event_category_id, c.event_class_id],
          );
        } else if (prev.event_class_id !== c.event_class_id) {
          await client.query(`UPDATE athlete_categories SET event_class_id = $2 WHERE id = $1`, [prev.id, c.event_class_id]);
        }
      }
      if (this.deps.testHooks.afterCategoriesWritten) await this.deps.testHooks.afterCategoriesWritten();

      await client.query(
        `UPDATE athletes SET full_name=$2, birth_date=$3, gender=$4, weight=$5, kta_number=$6, tshirt_size=$7,
                pricing_package_id=$8, version = version + 1
          WHERE id = $1`,
        [athleteId, merged.full_name, merged.birth_date, merged.gender, merged.weight, merged.kta_number,
          pkg.includes_tshirt ? merged.tshirt_size : null, pkg.id],
      );
      await bumpRegistration(client, s);
      return { quote, athlete: athleteView(await loadAthlete(client, athleteId)) };
    });
  }

  /**
   * Hapus atlet dari roster dojo (kategori ikut terhapus lewat relasi DB).
   * Hanya boleh saat pendaftaran dibuka dan version cocok.
   * Keluaran: { success: true }.
   * Error: 404 atlet tidak ada / bukan milik dojo, 409 STALE_VERSION, 403 pendaftaran tutup.
   */
  async remove(s: DojoSession, athleteId: string, version: number) {
    return withTransaction(this.deps.pool, async (client) => {
      const ctx = await lockEventAndDojo(this.deps, client, s);
      const lock = await client.query(
        `SELECT version FROM athletes WHERE id = $1 AND dojo_registration_id = $2 FOR UPDATE`,
        [athleteId, s.dojo_registration_id],
      );
      const lockedAthlete = lock.rows[0];
      if (!lockedAthlete) throw notFound("Atlet tidak ditemukan");
      if (lockedAthlete.version !== version) {
        throw conflict("STALE_VERSION", "Data atlet sudah berubah, muat ulang sebelum menghapus");
      }
      openPricingType(ctx);
      await client.query(`DELETE FROM athletes WHERE id = $1`, [athleteId]);
      await bumpRegistration(client, s);
      return { success: true };
    });
  }

  /**
   * Catat persetujuan pernyataan pelatih (kotak tersendiri). Hanya saat pendaftaran dibuka.
   * Menyimpan waktu server ke dojo_registrations.declarations_accepted_at (ditimpa kalau diulang).
   * Keluaran: { accepted_at: "<ISO timestamp>" }.
   * Error: 400 DECLARATIONS_REQUIRED, 403 pendaftaran tutup, 404 event/dojo.
   */
  async acceptDeclarations(s: DojoSession, declarations: Declarations) {
    assertDeclarations(declarations);
    return withTransaction(this.deps.pool, async (client) => {
      const ctx = await lockEventAndDojo(this.deps, client, s);
      openPricingType(ctx);
      await client.query(
        `UPDATE dojo_registrations SET declarations_accepted_at = $2 WHERE id = $1`,
        [s.dojo_registration_id, ctx.now],
      );
      return { accepted_at: ctx.now.toISOString() };
    });
  }
}
