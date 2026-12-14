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

export interface CategoryInput { event_category_id: string; event_class_id: string }
export interface Declarations { documents: boolean; handbook: boolean; data_accuracy: boolean }

export interface AthleteFields {
  full_name: string;
  birth_date: string;
  gender: number;
  weight: number;
  kta_number?: string | null;
  tshirt_size?: string | null;
  categories: CategoryInput[];
}

export interface CreateAthleteInput extends AthleteFields {
  id: string;
  declarations?: Declarations;
  confirmed_fee?: number;
}

export interface UpdateAthleteInput extends Partial<AthleteFields> {
  version: number;
  declarations?: Declarations;
  confirmed_fee?: number;
}

interface LockedContext {
  event: {
    id: string; registration_start: Date; registration_end: Date; early_bird_end: Date; age_reference_date: string;
  };
  now: Date;
}

interface PackageRow { id: string; pricing_type: PricingType; category_count: number; price: number; includes_tshirt: boolean }

export function assertDeclarations(d: Declarations | undefined) {
  // Ketiga pernyataan wajib true saat dojo mengunggah bukti transfer.
  if (!d || d.documents !== true || d.handbook !== true || d.data_accuracy !== true) {
    throw badRequest("DECLARATIONS_REQUIRED", "Ketiga pernyataan wajib disetujui");
  }
}

/** Urutan lock konsisten: event dulu (share), lalu dojo registration (update). Waktu dibaca setelah lock. */
async function lockEventAndDojo(deps: AppDeps, client: PoolClient, s: DojoSession): Promise<LockedContext> {
  const ev = await client.query(
    `SELECT id, registration_start, registration_end, early_bird_end, age_reference_date, is_active
       FROM events WHERE id = $1 FOR SHARE`,
    [s.event_id],
  );
  const event = ev.rows[0];
  if (!event || !event.is_active) throw notFound("Event tidak ditemukan");
  const dr = await client.query(
    `SELECT id FROM dojo_registrations WHERE id = $1 AND event_id = $2 AND access_enabled FOR UPDATE`,
    [s.dojo_registration_id, s.event_id],
  );
  if (!dr.rows[0]) throw notFound("Pendaftaran dojo tidak ditemukan");
  const now = await deps.clock.now(client);
  return { event, now };
}

function openPricingType(ctx: LockedContext): PricingType {
  const period = currentPeriod(ctx.event, ctx.now);
  if (!period.open) {
    throw new AppError(403, period.reason === "CLOSED" ? "REGISTRATION_CLOSED" : "REGISTRATION_NOT_OPEN",
      period.reason === "CLOSED" ? "Pendaftaran sudah ditutup" : "Pendaftaran belum dibuka");
  }
  return period.pricingType;
}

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

async function findPackage(client: PoolClient, eventId: string, type: PricingType, count: number): Promise<PackageRow> {
  const { rows } = await client.query<PackageRow>(
    `SELECT id, pricing_type, category_count, price, includes_tshirt
       FROM event_pricing_packages WHERE event_id = $1 AND pricing_type = $2 AND category_count = $3`,
    [eventId, type, count],
  );
  if (!rows[0]) throw new AppError(500, "PACKAGE_MISSING", "Paket harga event belum lengkap");
  return rows[0];
}

/** Nama atlet disimpan huruf kapital dengan spasi dirapikan, supaya seragam di daftar, Excel, dan bagan. */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleUpperCase("id-ID");
}

/** Rapikan & validasi field dasar. Mengubah input di tempat (nama dinormalisasi). */
function validateBasicFields(f: Partial<AthleteFields>) {
  if (f.full_name !== undefined) {
    f.full_name = normalizeName(f.full_name);
    if (!f.full_name) throw badRequest("INVALID_NAME", "Nama lengkap wajib diisi");
  }
  if (f.birth_date !== undefined && !isValidDateString(f.birth_date)) {
    throw badRequest("INVALID_BIRTH_DATE", "Tanggal lahir tidak valid");
  }
}

async function bumpRegistration(client: PoolClient, s: DojoSession) {
  // Pernyataan pelatih dicatat saat unggah bukti transfer (PaymentService), bukan di mutasi roster.
  await client.query(`UPDATE dojo_registrations SET version = version + 1 WHERE id = $1`, [s.dojo_registration_id]);
}

interface LoadedAthlete {
  [key: string]: any;
  categories: { id: string; event_category_id: string; event_class_id: string }[];
}

async function loadAthlete(client: PoolClient, id: string): Promise<LoadedAthlete | null> {
  const a = await client.query(
    `SELECT a.*, p.pricing_type, p.price, p.category_count, p.includes_tshirt
       FROM athletes a JOIN event_pricing_packages p ON p.id = a.pricing_package_id
      WHERE a.id = $1`,
    [id],
  );
  if (!a.rows[0]) return null;
  const c = await client.query(
    `SELECT id, event_category_id, event_class_id FROM athlete_categories WHERE athlete_id = $1`,
    [id],
  );
  return { ...a.rows[0], categories: c.rows as { id: string; event_category_id: string; event_class_id: string }[] };
}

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
   */
  async update(s: DojoSession, athleteId: string, input: UpdateAthleteInput, dryRun = false) {
    validateBasicFields(input);
    return withTransaction(this.deps.pool, async (client) => {
      const ctx = await lockEventAndDojo(this.deps, client, s);
      const lock = await client.query(
        `SELECT id, version FROM athletes WHERE id = $1 AND dojo_registration_id = $2 FOR UPDATE`,
        [athleteId, s.dojo_registration_id],
      );
      if (!lock.rows[0]) throw notFound("Atlet tidak ditemukan");
      if (lock.rows[0].version !== input.version) {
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

  async remove(s: DojoSession, athleteId: string, version: number) {
    return withTransaction(this.deps.pool, async (client) => {
      const ctx = await lockEventAndDojo(this.deps, client, s);
      const lock = await client.query(
        `SELECT version FROM athletes WHERE id = $1 AND dojo_registration_id = $2 FOR UPDATE`,
        [athleteId, s.dojo_registration_id],
      );
      if (!lock.rows[0]) throw notFound("Atlet tidak ditemukan");
      if (lock.rows[0].version !== version) {
        throw conflict("STALE_VERSION", "Data atlet sudah berubah, muat ulang sebelum menghapus");
      }
      openPricingType(ctx);
      await client.query(`DELETE FROM athletes WHERE id = $1`, [athleteId]);
      await bumpRegistration(client, s);
      return { success: true };
    });
  }

  /** Catat persetujuan pernyataan pelatih (kotak tersendiri). Hanya saat pendaftaran dibuka. */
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
