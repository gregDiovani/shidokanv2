import type { Pool } from "pg";
import { badRequest, notFound } from "../../lib/errors";

// Kontak dojo (nama instruktur/kepala dojo, WhatsApp, email, kota). Boleh diubah pelatih sendiri
// maupun panitia. Semua boleh kosong (string kosong = belum diisi), tapi bila diisi harus valid.
export interface ContactInput {
  coach_name: string;
  phone: string;
  city: string;
  email: string;
}

export const contactBodySchema = {
  type: "object",
  required: ["coach_name", "phone", "city", "email"],
  additionalProperties: false,
  properties: {
    coach_name: { type: "string", maxLength: 150 },
    phone: { type: "string", maxLength: 30 },
    city: { type: "string", maxLength: 100 },
    email: { type: "string", maxLength: 254 },
  },
} as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// 08xx atau +62xx: angka, spasi, dan tanda + - ( ) saja; minimal 6 digit.
const PHONE_RE = /^\+?[0-9][0-9\s()-]{5,}$/;

function normalize(b: ContactInput): ContactInput {
  const coach_name = b.coach_name.trim();
  const phone = b.phone.trim();
  const city = b.city.trim();
  const email = b.email.trim();
  if (email && !EMAIL_RE.test(email)) throw badRequest("INVALID_EMAIL", "Format email tidak valid");
  if (phone && !PHONE_RE.test(phone)) throw badRequest("INVALID_PHONE", "Nomor telepon tidak valid");
  return { coach_name, phone, city, email };
}

/** Perbarui kontak satu dojo dan kembalikan datanya. */
export async function updateDojoContact(pool: Pool, dojoId: string, body: ContactInput) {
  const contact = normalize(body);
  const { rows } = await pool.query(
    `UPDATE dojos SET coach_name = $2, phone = $3, city = $4, email = $5, updated_at = NOW()
      WHERE id = $1
      RETURNING id, dojo_code, name, city, coach_name, phone, email, is_active`,
    [dojoId, contact.coach_name, contact.phone, contact.city, contact.email],
  );
  if (!rows[0]) throw notFound("Dojo tidak ditemukan");
  return rows[0];
}
