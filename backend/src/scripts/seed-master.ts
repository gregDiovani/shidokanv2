import { withTransaction } from "../config/db";
import { seedEventMaster } from "../db/master-data";
import { arg, openVerifiedPool, runScript } from "./_common";

// Contoh: npm run db:seed-master -- --registration-start=2026-12-15T01:00:00Z [--confirm-db=shidokan_prod]
runScript(async () => {
  const registrationStart = arg("registration-start");
  if (!registrationStart || Number.isNaN(Date.parse(registrationStart))) {
    throw new Error("--registration-start=<ISO UTC> wajib (tanggal buka belum dikonfirmasi panitia)");
  }
  const { pool } = await openVerifiedPool();
  const exists = await pool.query(`SELECT 1 FROM events WHERE slug = 'samurai-dream-cup-ii-2027'`);
  if (exists.rowCount) {
    console.log("Event sudah ada, seed master dilewati");
  } else {
    const id = await withTransaction(pool, (c) => seedEventMaster(c, { registrationStart }));
    console.log(`Event dibuat: ${id}`);
  }
  await pool.end();
});
