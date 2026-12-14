import { runMigrations } from "../db/migrate";
import { openVerifiedPool, runScript } from "./_common";

runScript(async () => {
  const { pool } = await openVerifiedPool();
  const result = await runMigrations(pool);
  console.log(result === "applied" ? "Migrasi 001_init diterapkan" : "Skema sudah ada, migrasi dilewati");
  await pool.end();
});
