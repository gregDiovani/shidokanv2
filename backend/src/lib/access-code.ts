import { randomInt } from "node:crypto";

/** Huruf besar + angka tanpa karakter yang mudah tertukar (0/O, 1/I/L). */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const RANDOM_LEN = 4;
const SHORT_MAX = 10;

/** Nama pendek resmi per dojo_code; dojo lain diturunkan dari namanya. */
const DOJO_SHORT: Record<string, string> = {
  D01: "MUSASHI", D02: "LIONSBY", D03: "SHADOW", D04: "VORTEX", D05: "LIONBALI",
  D06: "IKIGAI", D07: "KLARAS", D08: "KPENERBANG", D09: "YOKATTA", D10: "ZORIN",
  D11: "BMA", D12: "ROUNIN", D13: "CHEETAH", D14: "RYU", D15: "SAMURAI",
  D16: "LOTUS", D17: "SFC", D18: "UNICOMBAT", D19: "SHIKON",
};

export function dojoShortName(dojoCode: string | null | undefined, name: string): string {
  const known = dojoCode ? DOJO_SHORT[dojoCode] : undefined;
  if (known) return known;
  const short = name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, SHORT_MAX);
  return short || "DOJO";
}

/** "samurai-dream-cup-ii-2027" -> "SDC27": inisial kata (angka romawi dilewati) + 2 digit tahun. */
export function eventTag(slug: string): string {
  const parts = slug.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let year = "";
  let initials = "";
  for (const p of parts) {
    if (/^\d{4}$/.test(p)) year = p.slice(2);
    else if (/^[ivxlcdm]+$/.test(p) && p.length <= 4) continue;
    else initials += p[0];
  }
  return (initials.toUpperCase().slice(0, 6) || "EV") + year;
}

/** Contoh: MUSASHI-SDC27-7K4Q. Maks 10 + 1 + 8 + 1 + 4 = 24 karakter (kolom VARCHAR(32)). */
export function makeAccessCode(dojoCode: string | null | undefined, dojoName: string, eventSlug: string): string {
  let rnd = "";
  for (let i = 0; i < RANDOM_LEN; i++) rnd += ALPHABET[randomInt(ALPHABET.length)];
  return `${dojoShortName(dojoCode, dojoName)}-${eventTag(eventSlug)}-${rnd}`;
}

/** Perbandingan kode tidak membedakan huruf besar/kecil dan spasi di tepi. */
export const normalizeAccessCode = (code: string) => code.trim().toUpperCase();
