// Konstanta status sesuai spec bagian 3.
export const ADMIN_ROLE = { ADMIN: 1, SUPERADMIN: 2 } as const;
export const GENDER = { MIXED: 0, MALE: 1, FEMALE: 2 } as const;
export const PRICING_TYPE = { EARLY_BIRD: 1, NORMAL: 2 } as const;
export type PricingType = 1 | 2;

export interface EventWindow {
  registration_start: Date;
  registration_end: Date;
  early_bird_end: Date;
}

export type RegistrationPeriod =
  | { open: true; pricingType: PricingType }
  | { open: false; reason: "NOT_OPEN" | "CLOSED" };

/**
 * Batas deadline eksklusif dan dibandingkan sebagai instant UTC.
 * Early Bird berakhir tepat di early_bird_end; pendaftaran tutup tepat di registration_end.
 */
export function currentPeriod(event: EventWindow, now: Date): RegistrationPeriod {
  const nowMs = now.getTime();
  if (nowMs < event.registration_start.getTime()) return { open: false, reason: "NOT_OPEN" };
  if (nowMs >= event.registration_end.getTime()) return { open: false, reason: "CLOSED" };
  return {
    open: true,
    pricingType: nowMs < event.early_bird_end.getTime() ? PRICING_TYPE.EARLY_BIRD : PRICING_TYPE.NORMAL,
  };
}

/**
 * Aturan tier saat edit kategori:
 * - ada disiplin baru (termasuk penggantian) -> seluruh paket ikut periode sekarang (confirmed);
 * - tidak ada tambahan (sama/pengurangan) -> tier lama dipertahankan (pengurangan = proposed).
 */
export function decidePricingType(
  oldCategoryIds: readonly string[],
  oldPricingType: PricingType,
  newCategoryIds: readonly string[],
  currentType: PricingType,
): PricingType {
  const oldCategorySet = new Set(oldCategoryIds);
  const hasNewDiscipline = newCategoryIds.some((id) => !oldCategorySet.has(id));
  return hasNewDiscipline ? currentType : oldPricingType;
}

/** Usia penuh pada tanggal acuan; dihitung dari string tanggal agar bebas zona waktu. */
export function ageOn(birthDate: string, referenceDate: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [ry, rm, rd] = referenceDate.split("-").map(Number);
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) age -= 1;
  return age;
}

export function isValidDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export interface ClassRule {
  gender: number;
  min_age: number;
  max_age: number | null;
  is_active: boolean;
}

/** Filter hanya usia, gender, disiplin. Berat badan tidak membatasi pilihan kelas. */
export function isClassEligible(cls: ClassRule, age: number, gender: number): boolean {
  if (!cls.is_active) return false;
  if (cls.gender !== GENDER.MIXED && cls.gender !== gender) return false;
  if (age < cls.min_age) return false;
  if (cls.max_age !== null && age > cls.max_age) return false;
  return true;
}

/** Deteksi tipe file dari signature (magic bytes), bukan dari nama/Content-Type klien. */
export function detectReceiptMime(buf: Buffer): "application/pdf" | "image/jpeg" | "image/png" | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length >= 8 && png.every((b, i) => buf[i] === b)) return "image/png";
  return null;
}

/** Nama file disimpan hanya untuk tampilan; buang path dan karakter kontrol. */
export function sanitizeFileName(name: string | undefined, mime: string): string {
  const base = (name ?? "").split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "").trim().slice(0, 200);
  if (cleaned) return cleaned;
  const ext = mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : "jpg";
  return `bukti_transfer.${ext}`;
}

// Jam diikutkan karena satu dojo bisa upload beberapa bukti di hari yang sama; tanpa jam nama bentrok.
// Waktu WIB supaya tanggal sama dengan yang dilihat panitia (created_at tersimpan UTC).
const WIB_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/**
 * Nama bukti transfer yang ditampilkan di daftar dan dipakai saat diunduh:
 * bukti_transfer_NamaDojo_YYYY-MM-DD_HHmm.ext. Dihitung saat dibaca, bukan disimpan, supaya bukti lama
 * ikut seragam dan nama asli upload tetap ada di DB sebagai jejak bila ada sengketa.
 */
export function receiptFileName(dojoName: string, uploadedAt: Date, mime: string): string {
  const parts = Object.fromEntries(WIB_PARTS.formatToParts(uploadedAt).map((x) => [x.type, x.value]));
  // Hanya huruf/angka ASCII: aman di semua OS dan tidak perlu di-escape di header.
  const dojo = dojoName.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+/, "").slice(0, 60).replace(/_+$/, "") || "Dojo";
  // Ekstensi dari mime hasil deteksi signature, bukan dari nama upload yang bisa tidak sesuai isi.
  const ext = mime === "application/pdf" ? "pdf" : mime === "image/png" ? "png" : "jpg";
  return `bukti_transfer_${dojo}_${parts.year}-${parts.month}-${parts.day}_${parts.hour}${parts.minute}.${ext}`;
}
