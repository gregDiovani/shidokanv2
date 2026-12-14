import { readFileSync } from "node:fs";
import path from "node:path";
import type { Pool } from "pg";
import { withTransaction } from "../config/db";

export const MIGRATIONS_DIR = path.resolve(__dirname, "../../migrations");

/**
 * Patch kolom tambahan, aman dijalankan berulang (IF NOT EXISTS). Dipakai untuk database
 * yang skema awalnya sudah ada, tanpa menambah tabel tracking migrasi.
 */
const ADDITIVE_PATCHES = [
  `ALTER TABLE dojos ADD COLUMN IF NOT EXISTS email VARCHAR(254) NOT NULL DEFAULT ''`,
  // Dokumen per event (mis. Technical Handbook PDF). Satu dokumen per (event, kind).
  `CREATE TABLE IF NOT EXISTS event_documents (
     id UUID PRIMARY KEY,
     event_id UUID NOT NULL REFERENCES events(id),
     kind VARCHAR(40) NOT NULL,
     file_name VARCHAR(255) NOT NULL,
     mime_type VARCHAR(100) NOT NULL,
     file_data BYTEA NOT NULL,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
     UNIQUE (event_id, kind)
   )`,
  // Soft delete bukti transfer: pelatih "menghapus" = disembunyikan, file tetap tersimpan untuk panitia.
  `ALTER TABLE payments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
  // Nama atlet kini disimpan huruf kapital (lihat normalizeName); seragamkan data lama. Idempoten.
  `UPDATE athletes SET full_name = upper(regexp_replace(btrim(full_name), '\\s+', ' ', 'g'))
    WHERE full_name <> upper(regexp_replace(btrim(full_name), '\\s+', ' ', 'g'))`,
];

/**
 * MVP: satu migrasi awal, dianggap sudah diterapkan bila tabel events ada.
 * Setelah itu patch aditif idempoten tetap dijalankan agar database lama ikut diperbarui.
 */
export async function runMigrations(pool: Pool): Promise<"applied" | "skipped"> {
  const { rows } = await pool.query(`SELECT to_regclass('public.events') IS NOT NULL AS exists`);
  const existed = rows[0].exists as boolean;
  if (!existed) {
    const sql = readFileSync(path.join(MIGRATIONS_DIR, "001_init.sql"), "utf8");
    await withTransaction(pool, (client) => client.query(sql));
  }
  for (const patch of ADDITIVE_PATCHES) await pool.query(patch);
  return existed ? "skipped" : "applied";
}
