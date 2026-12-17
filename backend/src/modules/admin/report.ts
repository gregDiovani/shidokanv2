import ExcelJS from "exceljs";
import type { Pool } from "pg";
import { ageOn } from "../../lib/domain";

const wib = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }).format(d) : "";

const tierName = (t: number) => (t === 1 ? "Early Bird" : "Normal");
const genderName = (g: number) => (g === 1 ? "Putra" : g === 2 ? "Putri" : "Campuran");

/** dojoRegistrationId: hanya satu dojo (Excel dari halaman detail dojo); kosong = seluruh event. */
export async function buildEventReport(
  pool: Pool, eventId: string, opts: { dojoRegistrationId?: string } = {},
): Promise<Buffer> {
  const only = opts.dojoRegistrationId ?? null;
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
      WHERE a.event_id = $1 AND ($2::uuid IS NULL OR a.dojo_registration_id = $2)
      GROUP BY d.name, d.city, a.id, p.id
      ORDER BY d.name, a.full_name`,
    [eventId, only],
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
      WHERE a.event_id = $1 AND ($2::uuid IS NULL OR a.dojo_registration_id = $2)
      ORDER BY c.code, k.created_at, k.code, a.full_name`,
    [eventId, only],
  );
  const dojos = await pool.query(
    `SELECT d.dojo_code, d.name, d.city, d.coach_name, d.phone, d.email, dr.declarations_accepted_at,
            (SELECT count(*) FROM athletes a WHERE a.dojo_registration_id = dr.id)::int AS athletes,
            (SELECT coalesce(sum(p.price),0) FROM athletes a JOIN event_pricing_packages p ON p.id = a.pricing_package_id
              WHERE a.dojo_registration_id = dr.id)::bigint AS registration_fee,
            (SELECT count(*) FROM payments pm WHERE pm.dojo_registration_id = dr.id AND pm.deleted_at IS NULL)::int AS receipts
       FROM dojo_registrations dr JOIN dojos d ON d.id = dr.dojo_id
      WHERE dr.event_id = $1 AND ($2::uuid IS NULL OR dr.id = $2) ORDER BY d.name`,
    [eventId, only],
  );

  const workbook = new ExcelJS.Workbook();
  // Sheet pertama = yang terbuka saat file dibuka: daftar peserta siap cetak untuk timbang badan.
  await addWeighInSheet(workbook, pool, eventId, only);
  const athleteSheet = workbook.addWorksheet("Atlet");
  athleteSheet.columns = [
    { header: "Dojo", key: "dojo", width: 28 }, { header: "Kota", key: "city", width: 16 },
    { header: "Nama", key: "full_name", width: 28 }, { header: "Tgl lahir", key: "birth_date", width: 12 },
    { header: "Gender", key: "gender", width: 10 }, { header: "Berat (kg)", key: "weight", width: 10 },
    // Kolom Kaos dihapus: hadiah Early Bird diganti tas lipat (tanpa ukuran). Data tshirt_size lama tetap di DB.
    { header: "No. KTA", key: "kta_number", width: 16 },
    { header: "Kelas", key: "classes", width: 50 }, { header: "Tier", key: "tier", width: 12 },
    { header: "Jml kategori", key: "category_count", width: 12 }, { header: "Biaya (IDR)", key: "price", width: 14 },
    { header: "Didaftarkan (WIB)", key: "created_at", width: 22 },
  ];
  for (const athlete of athletes.rows) {
    athleteSheet.addRow({
      ...athlete, gender: genderName(athlete.gender), tier: tierName(athlete.pricing_type), created_at: wib(athlete.created_at),
    });
  }
  const classSheet = workbook.addWorksheet("Kelas");
  classSheet.columns = [
    { header: "Disiplin", key: "discipline", width: 14 }, { header: "Kode", key: "class_code", width: 8 },
    { header: "Kelas", key: "class_name", width: 14 }, { header: "Gender kelas", key: "gender", width: 12 },
    { header: "Dojo", key: "dojo", width: 28 }, { header: "Atlet", key: "full_name", width: 28 },
    { header: "Tgl lahir", key: "birth_date", width: 12 }, { header: "Berat (kg)", key: "weight", width: 10 },
  ];
  for (const entry of classRows.rows) classSheet.addRow({ ...entry, gender: genderName(entry.gender) });
  const dojoSheet = workbook.addWorksheet("Dojo");
  dojoSheet.columns = [
    { header: "Kode", key: "dojo_code", width: 12 }, { header: "Dojo", key: "name", width: 28 },
    { header: "Kota", key: "city", width: 16 }, { header: "Pelatih", key: "coach_name", width: 22 },
    { header: "Telepon", key: "phone", width: 16 }, { header: "Email", key: "email", width: 24 },
    { header: "Atlet", key: "athletes", width: 8 },
    { header: "Total biaya pendaftaran (IDR)", key: "registration_fee", width: 26 },
    { header: "Jml bukti transfer", key: "receipts", width: 18 },
    { header: "Pernyataan disetujui (WIB)", key: "declarations_accepted_at", width: 24 },
  ];
  for (const dojo of dojos.rows) dojoSheet.addRow({ ...dojo, declarations_accepted_at: wib(dojo.declarations_accepted_at) });
  for (const sheet of [athleteSheet, classSheet, dojoSheet]) {
    sheet.getRow(1).font = { bold: true };
    // Panah filter Excel di header (mis. saring kolom Dojo) + header tetap terlihat saat scroll.
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** "-75" -> "−75 kg"; "Open"/nama non-berat apa adanya. */
const weightClassLabel = (name: string) => (/^[-+]\d/.test(name) ? `${name.replace(/^-/, "−")} kg` : name);

/**
 * Lembar timbang badan resmi (dicetak untuk hari timbang): satu baris per atlet, dikelompokkan per dojo.
 * Atlet multi-disiplin cukup ditimbang sekali; "Batas maks" = batas atas kelas berat terkecil yang diikuti.
 * Kelas berat lebih tinggi boleh, jadi hanya batas atas yang dicek. Penyesuaian kelas dilakukan panitia di sistem.
 */
async function addWeighInSheet(workbook: ExcelJS.Workbook, pool: Pool, eventId: string, only: string | null) {
  const event = (await pool.query(`SELECT name, age_reference_date FROM events WHERE id = $1`, [eventId])).rows[0];
  const { rows } = await pool.query(
    `SELECT d.name AS dojo, d.city, a.full_name, a.birth_date, a.gender, a.weight,
            string_agg(c.name || ' ' || k.name, '|' ORDER BY c.code) AS classes,
            min(k.max_weight) AS max_weight
       FROM athletes a
       JOIN dojo_registrations dr ON dr.id = a.dojo_registration_id
       JOIN dojos d ON d.id = dr.dojo_id
       JOIN athlete_categories ac ON ac.athlete_id = a.id
       JOIN event_categories c ON c.id = ac.event_category_id
       JOIN event_classes k ON k.id = ac.event_class_id
      WHERE a.event_id = $1 AND ($2::uuid IS NULL OR a.dojo_registration_id = $2)
      GROUP BY d.name, d.city, a.id
      ORDER BY d.name, a.full_name`,
    [eventId, only],
  );

  const sheet = workbook.addWorksheet("Daftar Peserta", {
    pageSetup: {
      orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
      printTitlesRow: "3:3",
    },
    headerFooter: { oddFooter: "Halaman &P dari &N" },
    views: [{ state: "frozen", ySplit: 3 }],
  });
  const columns = [
    { header: "No", width: 5 }, { header: "Nama", width: 30 }, { header: "Gender", width: 8 },
    { header: "Umur", width: 6 }, { header: "Kelas yang diikuti", width: 42 },
    { header: "Batas maks (kg)", width: 12 }, { header: "Berat daftar (kg)", width: 12 },
    { header: "Berat timbang (kg)", width: 14 }, { header: "Sesuai?", width: 9 },
    { header: "Paraf", width: 10 }, { header: "Catatan", width: 26 },
  ];
  sheet.columns = columns.map((c) => ({ width: c.width }));

  sheet.mergeCells(1, 1, 1, columns.length);
  sheet.getCell(1, 1).value = `DAFTAR PESERTA & TIMBANG BADAN · ${event?.name ?? ""}`;
  sheet.getCell(1, 1).font = { bold: true, size: 14 };
  sheet.mergeCells(2, 1, 2, columns.length);
  sheet.getCell(2, 1).value =
    "Ketik berat timbang -> kolom Sesuai? terisi otomatis (Ya bila <= Batas maks). Kelas berat lebih tinggi boleh. Bila Tidak, catat kelas baru lalu ubah di sistem panitia.";
  sheet.getCell(2, 1).font = { italic: true, size: 9, color: { argb: "FF555555" } };

  const header = sheet.getRow(3);
  header.values = columns.map((c) => c.header);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  header.height = 30;
  header.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF8B0000" } }; });

  const thin = { style: "thin" as const, color: { argb: "FF999999" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const refDate = event?.age_reference_date as string;

  let currentDojo: string | null = null;
  let no = 0;
  for (const athlete of rows) {
    if (athlete.dojo !== currentDojo) {
      currentDojo = athlete.dojo;
      const count = rows.filter((x) => x.dojo === athlete.dojo).length;
      const city = athlete.city && athlete.city.trim() !== "-" ? ` · ${athlete.city}` : "";
      const dojoRow = sheet.addRow([`${athlete.dojo}${city} (${count} atlet)`]);
      sheet.mergeCells(dojoRow.number, 1, dojoRow.number, columns.length);
      dojoRow.font = { bold: true };
      dojoRow.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDEDED" } };
      dojoRow.getCell(1).border = border;
    }
    no += 1;
    const classes = String(athlete.classes).split("|").map((c: string) => {
      const [discipline, ...rest] = c.split(" ");
      return `${discipline} ${weightClassLabel(rest.join(" "))}`;
    }).join(", ");
    const row = sheet.addRow([
      no, athlete.full_name, genderName(athlete.gender), refDate ? ageOn(athlete.birth_date, refDate) : "",
      classes, athlete.max_weight ?? "Bebas", athlete.weight, null, null, "", "",
    ]);
    const rowNo = row.number;
    // Sesuai? dihitung otomatis dari berat timbang (H) vs batas maks (F); kosong selama belum ditimbang,
    // jadi lembar cetak tetap bisa diisi tangan.
    row.getCell(9).value = {
      formula: `IF(H${rowNo}="","",IF(F${rowNo}="Bebas","Ya",IF(H${rowNo}<=F${rowNo},"Ya","Tidak")))`,
    } as ExcelJS.CellFormulaValue;
    // Berat timbang hanya menerima angka wajar supaya salah ketik (mis. "70,5kg") langsung ketahuan.
    row.getCell(8).dataValidation = {
      type: "decimal", operator: "between", formulae: [1, 300], allowBlank: true, showErrorMessage: true,
      errorTitle: "Berat tidak valid", error: "Isi angka berat dalam kg, misalnya 70.5",
    };
    row.getCell(8).numFmt = "0.0";
    row.height = 24;
    row.alignment = { vertical: "middle", wrapText: true };
    for (const col of [1, 3, 4, 6, 7, 8, 9]) row.getCell(col).alignment = { vertical: "middle", horizontal: "center" };
    row.getCell(9).font = { bold: true };
    row.eachCell({ includeEmpty: true }, (cell) => { cell.border = border; });
  }

  // Warna otomatis kolom Sesuai?: hijau = Ya, merah = Tidak.
  if (no > 0) {
    const ref = `I4:I${sheet.rowCount}`;
    sheet.addConditionalFormatting({
      ref,
      rules: [
        {
          type: "containsText", operator: "containsText", text: "Tidak", priority: 1,
          style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFF8D7DA" } }, font: { color: { argb: "FF9B1C1C" } } },
        },
        {
          type: "containsText", operator: "containsText", text: "Ya", priority: 2,
          style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFD4EDDA" } }, font: { color: { argb: "FF1E6B34" } } },
        },
      ],
    });
  }
}
