import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

type Row = [code: string, name: string, gender: 0 | 1 | 2, minAge: number, maxAge: number | null, minW: number | null, maxW: number | null];

/** Batas berat: bawah eksklusif, atas inklusif (proposed; konfirmasi panitia). */
function weightClasses(startCode: number, gender: 1 | 2, minAge: number, maxAge: number | null, limits: string[], prefix = ""): Row[] {
  const rows: Row[] = [];
  let prevMax: number | null = null;
  limits.forEach((label, i) => {
    const code = `${prefix}${startCode + i}`;
    if (label === "Open") {
      rows.push([code, "Open", gender, minAge, maxAge, null, null]);
    } else if (label.startsWith("-")) {
      const max = Number(label.slice(1));
      rows.push([code, label, gender, minAge, maxAge, prevMax, max]);
      prevMax = max;
    } else {
      rows.push([code, label, gender, minAge, maxAge, Number(label.slice(1)), null]);
    }
  });
  return rows;
}

export const KUMITE: Row[] = [
  ...weightClasses(1, 1, 6, 7, ["-25", "+25"]),
  ...weightClasses(3, 1, 8, 9, ["-30", "+30"]),
  ...weightClasses(5, 1, 10, 12, ["-35", "-45", "+45"]),
  ...weightClasses(8, 1, 13, 15, ["-45", "-55", "+55"]),
  ...weightClasses(11, 1, 16, 17, ["-60", "-70", "+70"]),
  ...weightClasses(14, 1, 18, null, ["-65", "-75", "+75"]),
  ...weightClasses(17, 2, 6, 7, ["Open"]),
  ...weightClasses(18, 2, 8, 9, ["Open"]),
  ...weightClasses(19, 2, 10, 12, ["-40", "+40"]),
  ...weightClasses(21, 2, 13, 17, ["-50", "+50"]),
  ...weightClasses(23, 2, 18, null, ["-60", "+60"]),
];

export const KATA: Row[] = [
  ["K1", "SD", 0, 6, 12, null, null],
  ["K2", "SMP", 0, 13, 15, null, null],
  ["K3", "SMA+", 0, 16, null, null, null],
];

export const KICKBOXING: Row[] = [
  // Kelas anak gabungan (putra/putri), "-15 tahun" (sampai 15 tahun, tanpa batas bawah), -55 kg.
  ["KB0", "-55", 0, 0, 15, null, 55],
  ...weightClasses(1, 1, 15, 17, ["-55", "-60", "-65", "-70", "+70"], "KB"),
  ...weightClasses(6, 1, 18, null, ["-60", "-65", "-70", "-75", "-85", "+85"], "KB"),
  ...weightClasses(12, 2, 15, 17, ["-50", "-55", "+55"], "KB"),
  ...weightClasses(15, 2, 18, null, ["-50", "-55", "-60", "+60"], "KB"),
];

export const PACKAGES: [pricingType: 1 | 2, count: number, price: number, tshirt: boolean][] = [
  [1, 1, 300000, true], [1, 2, 500000, true], [1, 3, 600000, true],
  [2, 1, 350000, false], [2, 2, 600000, false], [2, 3, 750000, false],
];

export const PAYMENT_INSTRUCTIONS = [
  "Bank: Bank Sinarmas",
  "No. rekening: 0059692771",
  "Atas nama: Perkumpulan Shidokan Honbu Indonesia",
].join("\n");

/** Deadline resmi (Technical Handbook), instant UTC eksklusif: 1 Jan 2027 & 16 Jan 2027 pukul 00.00 WIB. */
export const OFFICIAL_EARLY_BIRD_END = "2026-12-31T17:00:00Z";
export const OFFICIAL_REGISTRATION_END = "2027-01-15T17:00:00Z";

export interface EventSeedOptions {
  slug?: string;
  registrationStart: string;
  earlyBirdEnd?: string;
  registrationEnd?: string;
}

/** Master data event (bukan data dummy): aman untuk production. Mengembalikan id event. */
export async function seedEventMaster(client: PoolClient, o: EventSeedOptions): Promise<string> {
  const eventId = randomUUID();
  await client.query(
    `INSERT INTO events (id, name, slug, event_date, registration_start, registration_end, early_bird_end,
                         age_reference_date, payment_instructions, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE)`,
    [eventId, "Samurai Dream Cup II 2027", o.slug ?? "samurai-dream-cup-ii-2027", "2027-01-24",
      o.registrationStart, o.registrationEnd ?? OFFICIAL_REGISTRATION_END, o.earlyBirdEnd ?? OFFICIAL_EARLY_BIRD_END,
      "2026-12-31", PAYMENT_INSTRUCTIONS],
  );
  const groups: [string, string, Row[]][] = [["KUMITE", "Kumite", KUMITE], ["KATA", "Kata", KATA], ["KICKBOXING", "Kickboxing", KICKBOXING]];
  for (const [code, name, rows] of groups) {
    const catId = randomUUID();
    await client.query(`INSERT INTO event_categories (id, event_id, code, name) VALUES ($1,$2,$3,$4)`, [catId, eventId, code, name]);
    for (const [kCode, kName, gender, minAge, maxAge, minW, maxW] of rows) {
      await client.query(
        `INSERT INTO event_classes (id, event_category_id, code, name, gender, min_age, max_age, min_weight, max_weight)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [randomUUID(), catId, kCode, kName, gender, minAge, maxAge, minW, maxW],
      );
    }
  }
  for (const [type, count, price, tshirt] of PACKAGES) {
    await client.query(
      `INSERT INTO event_pricing_packages (id, event_id, pricing_type, category_count, price, includes_tshirt)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [randomUUID(), eventId, type, count, price, tshirt],
    );
  }
  return eventId;
}
