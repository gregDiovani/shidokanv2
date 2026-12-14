import ExcelJS from "exceljs";
import type { Pool } from "pg";

const wib = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }).format(d) : "";

const tierName = (t: number) => (t === 1 ? "Early Bird" : "Normal");
const genderName = (g: number) => (g === 1 ? "Putra" : g === 2 ? "Putri" : "Campuran");

export async function buildEventReport(pool: Pool, eventId: string): Promise<Buffer> {
  const athletes = await pool.query(
    `SELECT d.name AS dojo, d.city, a.id, a.full_name, a.birth_date, a.gender, a.weight, a.kta_number, a.tshirt_size,
            p.pricing_type, p.category_count, p.price, p.includes_tshirt, a.created_at,
            string_agg(c.code || ' ' || k.code || ' (' || k.name || ')', ', ' ORDER BY c.code) AS classes
       FROM athletes a
       JOIN dojo_registrations dr ON dr.id = a.dojo_registration_id
       JOIN dojos d ON d.id = dr.dojo_id
       JOIN event_pricing_packages p ON p.id = a.pricing_package_id
       LEFT JOIN athlete_categories ac ON ac.athlete_id = a.id
       LEFT JOIN event_categories c ON c.id = ac.event_category_id
       LEFT JOIN event_classes k ON k.id = ac.event_class_id
      WHERE a.event_id = $1
      GROUP BY d.name, d.city, a.id, p.id
      ORDER BY d.name, a.full_name`,
    [eventId],
  );
  const classRows = await pool.query(
    `SELECT c.name AS discipline, k.code AS class_code, k.name AS class_name, k.gender, d.name AS dojo,
            a.full_name, a.birth_date, a.weight
       FROM athlete_categories ac
       JOIN athletes a ON a.id = ac.athlete_id
       JOIN event_categories c ON c.id = ac.event_category_id
       JOIN event_classes k ON k.id = ac.event_class_id
       JOIN dojo_registrations dr ON dr.id = a.dojo_registration_id
       JOIN dojos d ON d.id = dr.dojo_id
      WHERE a.event_id = $1
      ORDER BY c.code, k.created_at, k.code, a.full_name`,
    [eventId],
  );
  const dojos = await pool.query(
    `SELECT d.dojo_code, d.name, d.city, d.coach_name, d.phone, d.email, dr.declarations_accepted_at,
            (SELECT count(*) FROM athletes a WHERE a.dojo_registration_id = dr.id)::int AS athletes,
            (SELECT coalesce(sum(p.price),0) FROM athletes a JOIN event_pricing_packages p ON p.id = a.pricing_package_id
              WHERE a.dojo_registration_id = dr.id)::bigint AS registration_fee,
            (SELECT count(*) FROM payments pm WHERE pm.dojo_registration_id = dr.id)::int AS receipts
       FROM dojo_registrations dr JOIN dojos d ON d.id = dr.dojo_id
      WHERE dr.event_id = $1 ORDER BY d.name`,
    [eventId],
  );

  const wb = new ExcelJS.Workbook();
  const s1 = wb.addWorksheet("Atlet");
  s1.columns = [
    { header: "Dojo", key: "dojo", width: 28 }, { header: "Kota", key: "city", width: 16 },
    { header: "Nama", key: "full_name", width: 28 }, { header: "Tgl lahir", key: "birth_date", width: 12 },
    { header: "Gender", key: "gender", width: 10 }, { header: "Berat (kg)", key: "weight", width: 10 },
    { header: "No. KTA", key: "kta_number", width: 16 }, { header: "Kaos", key: "tshirt_size", width: 8 },
    { header: "Kelas", key: "classes", width: 50 }, { header: "Tier", key: "tier", width: 12 },
    { header: "Jml kategori", key: "category_count", width: 12 }, { header: "Biaya (IDR)", key: "price", width: 14 },
    { header: "Didaftarkan (WIB)", key: "created_at", width: 22 },
  ];
  for (const a of athletes.rows) {
    s1.addRow({
      ...a, gender: genderName(a.gender), tier: tierName(a.pricing_type),
      tshirt_size: a.includes_tshirt ? a.tshirt_size : "", created_at: wib(a.created_at),
    });
  }
  const s2 = wb.addWorksheet("Kelas");
  s2.columns = [
    { header: "Disiplin", key: "discipline", width: 14 }, { header: "Kode", key: "class_code", width: 8 },
    { header: "Kelas", key: "class_name", width: 14 }, { header: "Gender kelas", key: "gender", width: 12 },
    { header: "Dojo", key: "dojo", width: 28 }, { header: "Atlet", key: "full_name", width: 28 },
    { header: "Tgl lahir", key: "birth_date", width: 12 }, { header: "Berat (kg)", key: "weight", width: 10 },
  ];
  for (const r of classRows.rows) s2.addRow({ ...r, gender: genderName(r.gender) });
  const s3 = wb.addWorksheet("Dojo");
  s3.columns = [
    { header: "Kode", key: "dojo_code", width: 12 }, { header: "Dojo", key: "name", width: 28 },
    { header: "Kota", key: "city", width: 16 }, { header: "Pelatih", key: "coach_name", width: 22 },
    { header: "Telepon", key: "phone", width: 16 }, { header: "Email", key: "email", width: 24 },
    { header: "Atlet", key: "athletes", width: 8 },
    { header: "Total biaya pendaftaran (IDR)", key: "registration_fee", width: 26 },
    { header: "Jml bukti transfer", key: "receipts", width: 18 },
    { header: "Pernyataan disetujui (WIB)", key: "declarations_accepted_at", width: 24 },
  ];
  for (const d of dojos.rows) s3.addRow({ ...d, declarations_accepted_at: wib(d.declarations_accepted_at) });
  for (const s of [s1, s2, s3]) s.getRow(1).font = { bold: true };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
