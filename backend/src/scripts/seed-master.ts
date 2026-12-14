import { withTransaction } from "../config/db";
import { OFFICIAL_EARLY_BIRD_END, OFFICIAL_REGISTRATION_END, seedEventMaster } from "../db/master-data";
import { arg, openVerifiedPool, runScript } from "./_common";

const SLUG = "samurai-dream-cup-ii-2027";

/**
 * Waktu ISO UTC, atau relatif terhadap sekarang untuk uji deadline: +30s, +5m, +2h, +1d, -10m.
 */
function parseTime(name: string): string | undefined {
  const raw = arg(name);
  if (raw === undefined) return undefined;
  const rel = /^([+-])(\d+)([smhd])$/.exec(raw);
  if (rel) {
    const unit = { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[rel[3] as "s" | "m" | "h" | "d"];
    return new Date(Date.now() + (rel[1] === "-" ? -1 : 1) * Number(rel[2]) * unit).toISOString();
  }
  if (Number.isNaN(Date.parse(raw))) throw new Error(`--${name} tidak valid: ${raw} (pakai ISO UTC atau +5m/+2h/+1d)`);
  return new Date(raw).toISOString();
}

function checkOrder(start: string, earlyBirdEnd: string, registrationEnd: string) {
  if (!(Date.parse(start) < Date.parse(earlyBirdEnd) && Date.parse(earlyBirdEnd) <= Date.parse(registrationEnd))) {
    throw new Error(
      `Urutan harus registration-start < early-bird-end <= registration-end (dapat ${start} / ${earlyBirdEnd} / ${registrationEnd})`,
    );
  }
}

const wib = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "medium" }) + " WIB";

/*
 * Buat event (sekali):
 *   npm run db:seed-master -- --registration-start=2026-12-15T01:00:00Z [--confirm-db=...]
 *
 * Uji deadline di local/staging (event sudah ada -> deadline diubah, data atlet tetap):
 *   npm run db:seed-master -- --early-bird-end=+3m --registration-end=+6m --confirm-db=shidokan_staging
 * Kembalikan ke tanggal resmi:
 *   npm run db:seed-master -- --restore-deadlines --confirm-db=shidokan_staging
 */
runScript(async () => {
  const restore = process.argv.includes("--restore-deadlines");
  const registrationStart = parseTime("registration-start");
  const earlyBirdEnd = restore ? OFFICIAL_EARLY_BIRD_END : parseTime("early-bird-end");
  const registrationEnd = restore ? OFFICIAL_REGISTRATION_END : parseTime("registration-end");

  const { env, pool } = await openVerifiedPool();
  try {
    const { rows } = await pool.query(
      `SELECT id, registration_start, early_bird_end, registration_end FROM events WHERE slug = $1`, [SLUG],
    );
    const existing = rows[0];

    if (!existing) {
      if (!registrationStart) {
        throw new Error("--registration-start=<ISO UTC> wajib (tanggal buka belum dikonfirmasi panitia)");
      }
      checkOrder(registrationStart, earlyBirdEnd ?? OFFICIAL_EARLY_BIRD_END, registrationEnd ?? OFFICIAL_REGISTRATION_END);
      const id = await withTransaction(pool, (c) => seedEventMaster(c, { registrationStart, earlyBirdEnd, registrationEnd }));
      console.log(`Event dibuat: ${id}`);
      return;
    }

    if (!registrationStart && !earlyBirdEnd && !registrationEnd) {
      console.log("Event sudah ada, seed master dilewati");
      return;
    }

    // Mengubah deadline event yang sudah berjalan hanya untuk pengujian, tidak pernah di production.
    if (env.APP_ENV === "production") {
      throw new Error("Mengubah deadline event yang sudah ada tidak diizinkan di production");
    }
    const next = {
      start: registrationStart ?? new Date(existing.registration_start).toISOString(),
      earlyBird: earlyBirdEnd ?? new Date(existing.early_bird_end).toISOString(),
      end: registrationEnd ?? new Date(existing.registration_end).toISOString(),
    };
    checkOrder(next.start, next.earlyBird, next.end);
    await pool.query(
      `UPDATE events SET registration_start = $2, early_bird_end = $3, registration_end = $4, updated_at = NOW()
        WHERE id = $1`,
      [existing.id, next.start, next.earlyBird, next.end],
    );
    console.log(restore ? "Deadline dikembalikan ke tanggal resmi:" : "Deadline event diubah (mode uji):");
    console.log(`  Buka         ${wib(next.start)}`);
    console.log(`  Early Bird   s.d. ${wib(next.earlyBird)}`);
    console.log(`  Tutup        ${wib(next.end)}`);
  } finally {
    await pool.end();
  }
});
