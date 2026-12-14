import { randomUUID } from "node:crypto";
import { withTransaction } from "../config/db";
import { openVerifiedPool, runScript } from "./_common";

// Atlet fiktif untuk local/staging, di atas dojo resmi dari seed-dojos. Production selalu ditolak.
// Urutan: seed-master -> seed-dojos -> seed-demo.

type DemoAthlete = [name: string, birth: string, gender: 1 | 2, weight: number, classes: [category: string, classCode: string][]];

// Kelas dipilih yang memang layak untuk usia per 31 Des 2026, supaya data demo lolos validasi yang sama dengan pelatih.
const DEMO: Record<string, DemoAthlete[]> = {
  D01: [
    ["Demo Arya Pratama", "2015-03-10", 1, 33, [["KUMITE", "5"], ["KATA", "K1"]]],
    ["Demo Sinta Lestari", "2011-07-20", 2, 48, [["KUMITE", "21"]]],
  ],
  D02: [
    ["Demo Bima Saputra", "1998-01-05", 1, 72, [["KUMITE", "15"], ["KICKBOXING", "KB9"]]],
  ],
  // D03 sengaja tanpa atlet: untuk menguji tampilan dojo kosong / filter "belum upload".
};

runScript(async () => {
  const { env, pool } = await openVerifiedPool();
  if (env.APP_ENV === "production") throw new Error("Seed demo dilarang di production");
  const ev = await pool.query(`SELECT id FROM events WHERE slug = 'samurai-dream-cup-ii-2027'`);
  if (!ev.rows[0]) throw new Error("Jalankan seed master dulu");
  const eventId = ev.rows[0].id;

  let added = 0;
  await withTransaction(pool, async (c) => {
    for (const [dojoCode, athletes] of Object.entries(DEMO)) {
      const reg = await c.query(
        `SELECT dr.id FROM dojo_registrations dr JOIN dojos d ON d.id = dr.dojo_id
          WHERE dr.event_id = $1 AND d.dojo_code = $2`,
        [eventId, dojoCode],
      );
      if (!reg.rows[0]) throw new Error(`Dojo ${dojoCode} belum terdaftar, jalankan seed dojos dulu`);
      const regId = reg.rows[0].id;

      // Idempoten: dojo yang sudah punya atlet dilewati, data uji manual tidak ditimpa.
      const has = await c.query(`SELECT 1 FROM athletes WHERE dojo_registration_id = $1 LIMIT 1`, [regId]);
      if (has.rowCount) continue;

      for (const [name, birth, gender, weight, classes] of athletes) {
        // Data demo selalu paket Early Bird (termasuk kaos) agar tampilan kaos ikut teruji.
        const pkg = await c.query(
          `SELECT id FROM event_pricing_packages WHERE event_id = $1 AND pricing_type = 1 AND category_count = $2`,
          [eventId, classes.length],
        );
        const athleteId = randomUUID();
        await c.query(
          `INSERT INTO athletes (id, event_id, dojo_registration_id, full_name, birth_date, gender, weight,
                                 kta_number, tshirt_size, pricing_package_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,NULL,'M',$8)`,
          [athleteId, eventId, regId, name, birth, gender, weight, pkg.rows[0].id],
        );
        for (const [catCode, classCode] of classes) {
          const k = await c.query(
            `SELECT c.id AS category_id, k.id AS class_id
               FROM event_classes k JOIN event_categories c ON c.id = k.event_category_id
              WHERE c.event_id = $1 AND c.code = $2 AND k.code = $3`,
            [eventId, catCode, classCode],
          );
          if (!k.rows[0]) throw new Error(`Kelas ${catCode}/${classCode} tidak ditemukan`);
          await c.query(
            `INSERT INTO athlete_categories (id, athlete_id, event_category_id, event_class_id) VALUES ($1,$2,$3,$4)`,
            [randomUUID(), athleteId, k.rows[0].category_id, k.rows[0].class_id],
          );
        }
        added += 1;
      }
    }
  });
  console.log(`Atlet demo ditambahkan: ${added}`);
  await pool.end();
});
