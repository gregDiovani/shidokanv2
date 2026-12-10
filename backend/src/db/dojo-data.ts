import { randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

/**
 * Dojo/cabang resmi peserta sesuai Technical Handbook Samurai Dream Cup II 2027 bagian C.
 * Nomor urut handbook dipakai sebagai dojo_code (D01..D19) supaya mudah dicocokkan dengan dokumen panitia.
 * Handbook menyebut daftar ini bisa diperbarui sampai 15 Januari 2027: cukup tambah baris lalu jalankan ulang seed.
 */
export const OFFICIAL_DOJOS: [code: string, name: string][] = [
  ["D01", "Musashi"],
  ["D02", "Lion Surabaya"],
  ["D03", "Shadow"],
  ["D04", "Vortex"],
  ["D05", "Lion Bali"],
  ["D06", "Ikigai"],
  ["D07", "Ksatria Laras"],
  ["D08", "Ksatria Penerbang"],
  ["D09", "Yokatta"],
  ["D10", "Zorin"],
  ["D11", "Bekasi Martial Arts"],
  ["D12", "Rounin"],
  ["D13", "Cheetah"],
  ["D14", "Ryu"],
  ["D15", "Samurai Creed"],
  ["D16", "Lotus"],
  ["D17", "SFC"],
  ["D18", "Unicombat"],
  ["D19", "Shikon Fight Club"],
];

/** Kontak pelatih tidak ada di handbook; diisi dari file terpisah (data pribadi, jangan di-commit). */
export interface DojoContact { city: string; coach_name: string; phone: string }

// Kolom wajib NOT NULL; "-" menandai kontak yang belum diisi panitia.
const UNKNOWN = "-";

export interface SeedDojoResult {
  code: string;
  name: string;
  dojoCreated: boolean;
  /** Hanya terisi bila pendaftaran ke event baru dibuat: kode lama tidak pernah dibaca ulang. */
  accessCode: string | null;
  contactMissing: boolean;
}

/**
 * Idempoten: dojo dicari berdasarkan dojo_code, pendaftaran event berdasarkan (event_id, dojo_id).
 * Dojo yang sudah ada tidak dibuatkan kode baru; untuk kode baru pakai reset-code di panel panitia.
 */
export async function seedOfficialDojos(
  client: PoolClient,
  eventId: string,
  opts: { contacts?: Map<string, DojoContact>; accessCodeFor: (code: string) => string },
): Promise<SeedDojoResult[]> {
  const results: SeedDojoResult[] = [];
  for (const [code, name] of OFFICIAL_DOJOS) {
    const contact = opts.contacts?.get(code);
    const existing = await client.query(`SELECT id, city, coach_name, phone FROM dojos WHERE dojo_code = $1`, [code]);
    let dojoId: string = existing.rows[0]?.id;
    let contactMissing: boolean;

    if (!dojoId) {
      dojoId = randomUUID();
      await client.query(
        `INSERT INTO dojos (id, dojo_code, name, city, coach_name, phone) VALUES ($1,$2,$3,$4,$5,$6)`,
        [dojoId, code, name, contact?.city ?? UNKNOWN, contact?.coach_name ?? UNKNOWN, contact?.phone ?? UNKNOWN],
      );
      contactMissing = !contact;
    } else {
      // Nama ikut handbook terbaru; kontak hanya ditimpa bila file kontak menyediakannya.
      await client.query(
        `UPDATE dojos SET name = $2,
                city = coalesce($3, city), coach_name = coalesce($4, coach_name), phone = coalesce($5, phone)
          WHERE id = $1`,
        [dojoId, name, contact?.city ?? null, contact?.coach_name ?? null, contact?.phone ?? null],
      );
      const r = existing.rows[0];
      contactMissing = !contact && [r.city, r.coach_name, r.phone].includes(UNKNOWN);
    }

    const accessCode = opts.accessCodeFor(code);
    const reg = await client.query(
      `INSERT INTO dojo_registrations (id, event_id, dojo_id, access_code) VALUES ($1,$2,$3,$4)
       ON CONFLICT (event_id, dojo_id) DO NOTHING RETURNING id`,
      [randomUUID(), eventId, dojoId, accessCode],
    );
    results.push({
      code, name, dojoCreated: !existing.rows[0], accessCode: reg.rowCount ? accessCode : null, contactMissing,
    });
  }
  return results;
}

/** Sama dengan newAccessCode() di admin.route: 24 karakter hex acak. */
export const randomAccessCode = () => randomBytes(12).toString("hex");
