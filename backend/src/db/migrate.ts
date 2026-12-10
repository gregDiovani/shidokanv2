import { readFileSync } from "node:fs";
import path from "node:path";
import type { Pool } from "pg";
import { withTransaction } from "../config/db";

export const MIGRATIONS_DIR = path.resolve(__dirname, "../../migrations");

/**
 * MVP: hanya satu migrasi awal; dianggap sudah diterapkan bila tabel events ada.
 * Tidak memakai tabel tracking supaya skema tetap 10 tabel sesuai spec.
 */
export async function runMigrations(pool: Pool): Promise<"applied" | "skipped"> {
  const { rows } = await pool.query(`SELECT to_regclass('public.events') IS NOT NULL AS exists`);
  if (rows[0].exists) return "skipped";
  const sql = readFileSync(path.join(MIGRATIONS_DIR, "001_init.sql"), "utf8");
  await withTransaction(pool, (client) => client.query(sql));
  return "applied";
}
