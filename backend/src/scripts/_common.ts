import { loadEnv } from "../config/env";
import { createPool } from "../config/db";

export function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit?.slice(name.length + 3);
}

/**
 * Cek identitas environment sebelum menulis ke database.
 * Di staging/production operator wajib menyebut nama database target (--confirm-db=...).
 */
export async function openVerifiedPool() {
  const env = loadEnv();
  const pool = createPool(env.DATABASE_URL);
  const { rows } = await pool.query("SELECT current_database() AS db");
  const db = rows[0].db as string;
  console.log(`APP_ENV=${env.APP_ENV} database=${db}`);
  if ((env.APP_ENV === "staging" || env.APP_ENV === "production") && arg("confirm-db") !== db) {
    await pool.end();
    throw new Error(`Tambahkan --confirm-db=${db} untuk memastikan target database benar`);
  }
  return { env, pool };
}

export function runScript(fn: () => Promise<void>) {
  fn().then(() => process.exit(0)).catch((err) => {
    console.error("Gagal:", err.message);
    process.exit(1);
  });
}
