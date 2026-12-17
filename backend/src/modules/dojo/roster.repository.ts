import type { Pool, PoolClient } from "pg";
import { currentPeriod, receiptFileName } from "../../lib/domain";

type Db = Pool | PoolClient;

/**
 * Roster + bukti transfer satu dojo. Tidak pernah mengambil kolom BYTEA di query daftar.
 * Bukti yang dihapus pelatih (soft delete) tidak ikut, baik untuk pelatih maupun panitia.
 */
export async function loadRoster(
  db: Db, dojoRegistrationId: string, now: Date,
) {
  // Empat query tidak saling bergantung (semua cukup dojoRegistrationId), jadi dijalankan bersamaan:
  // waktu tunggu jadi selama query terlama, bukan jumlah keempatnya. Di Pool tiap query memakai
  // koneksi sendiri; di PoolClient (transaksi) pg tetap mengantrekan, jadi hasilnya sama-sama benar.
  const [reg, athletes, cats, receipts] = await Promise.all([
    db.query(
      `SELECT dr.id, dr.event_id, dr.dojo_id, dr.version, dr.access_enabled, dr.declarations_accepted_at,
              d.dojo_code, d.name AS dojo_name, d.city, d.coach_name, d.phone, d.email,
              e.name AS event_name, e.slug, e.event_date, e.registration_start, e.registration_end,
              e.early_bird_end, e.age_reference_date, e.payment_instructions
         FROM dojo_registrations dr
         JOIN dojos d ON d.id = dr.dojo_id
         JOIN events e ON e.id = dr.event_id
        WHERE dr.id = $1`,
      [dojoRegistrationId],
    ),
    db.query(
      `SELECT a.id, a.full_name, a.birth_date, a.gender, a.weight, a.kta_number, a.tshirt_size, a.version,
              a.created_at, a.updated_at,
              p.id AS package_id, p.pricing_type, p.category_count, p.price, p.includes_tshirt
         FROM athletes a
         JOIN event_pricing_packages p ON p.id = a.pricing_package_id
        WHERE a.dojo_registration_id = $1
        ORDER BY a.created_at, a.id`,
      [dojoRegistrationId],
    ),
    db.query(
      `SELECT ac.id, ac.athlete_id, ac.event_category_id, c.code AS category_code, c.name AS category_name,
              ac.event_class_id, k.code AS class_code, k.name AS class_name
         FROM athlete_categories ac
         JOIN athletes a ON a.id = ac.athlete_id
         JOIN event_categories c ON c.id = ac.event_category_id
         JOIN event_classes k ON k.id = ac.event_class_id
        WHERE a.dojo_registration_id = $1
        ORDER BY c.code`,
      [dojoRegistrationId],
    ),
    db.query(
      `SELECT id, file_name, mime_type, octet_length(file_data) AS size_bytes, created_at
         FROM payments
        WHERE dojo_registration_id = $1 AND deleted_at IS NULL
        ORDER BY created_at, id`,
      [dojoRegistrationId],
    ),
  ]);
  const registration = reg.rows[0];
  // Pendaftaran tidak ada: tiga query lain sudah jalan tapi kosong; kasus langka (ID salah), tidak perlu dihemat.
  if (!registration) return null;

  const byAthlete = new Map<string, any[]>();
  for (const c of cats.rows) {
    const list = byAthlete.get(c.athlete_id) ?? [];
    list.push({
      id: c.id,
      event_category_id: c.event_category_id,
      category_code: c.category_code,
      category_name: c.category_name,
      event_class_id: c.event_class_id,
      class_code: c.class_code,
      class_name: c.class_name,
    });
    byAthlete.set(c.athlete_id, list);
  }

  const tiers = new Map<string, { pricing_type: number; category_count: number; price: number; athletes: number }>();
  let totalFee = 0;
  let totalDisciplines = 0;
  const athleteViews = athletes.rows.map((a) => {
    const categories = byAthlete.get(a.id) ?? [];
    totalFee += a.price;
    totalDisciplines += categories.length;
    const tier = tiers.get(a.package_id) ?? {
      pricing_type: a.pricing_type, category_count: a.category_count, price: a.price, athletes: 0,
    };
    tier.athletes += 1;
    tiers.set(a.package_id, tier);
    return {
      id: a.id,
      full_name: a.full_name,
      birth_date: a.birth_date,
      gender: a.gender,
      weight: a.weight,
      kta_number: a.kta_number,
      tshirt_size: a.includes_tshirt ? a.tshirt_size : null,
      version: a.version,
      created_at: a.created_at,
      updated_at: a.updated_at,
      package: {
        id: a.package_id,
        pricing_type: a.pricing_type,
        category_count: a.category_count,
        // Biaya pendaftaran yang ditetapkan, bukan jumlah yang sudah dibayar.
        fee: a.price,
        includes_tshirt: a.includes_tshirt,
      },
      categories,
    };
  });

  return {
    event: {
      id: registration.event_id,
      name: registration.event_name,
      slug: registration.slug,
      event_date: registration.event_date,
      registration_start: registration.registration_start,
      registration_end: registration.registration_end,
      early_bird_end: registration.early_bird_end,
      age_reference_date: registration.age_reference_date,
      payment_instructions: registration.payment_instructions,
      server_time: now,
      period: currentPeriod(registration, now),
    },
    dojo: { id: registration.dojo_id, dojo_code: registration.dojo_code, name: registration.dojo_name, city: registration.city, coach_name: registration.coach_name, phone: registration.phone, email: registration.email },
    registration: {
      id: registration.id,
      version: registration.version,
      access_enabled: registration.access_enabled,
      declarations_accepted_at: registration.declarations_accepted_at,
    },
    athletes: athleteViews,
    // Nama tampilan seragam dengan nama unduhan; nama asli upload tidak dikirim ke klien.
    receipts: receipts.rows.map((receipt) => ({ ...receipt, file_name: receiptFileName(registration.dojo_name, receipt.created_at, receipt.mime_type) })),
    totals: {
      athletes: athleteViews.length,
      disciplines: totalDisciplines,
      registration_fee: totalFee,
      by_tier: [...tiers.values()].sort((x, y) => x.pricing_type - y.pricing_type || x.category_count - y.category_count),
    },
  };
}
