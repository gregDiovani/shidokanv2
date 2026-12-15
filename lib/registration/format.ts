import type { EventClass, Gender, Period, PricingPackage, PricingType } from './api'
import type { Lang } from '@/lib/i18n'

export const PRICING_TYPE = { EARLY_BIRD: 1, NORMAL: 2 } as const
export const TSHIRT_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'] as const
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024
export const RECEIPT_ACCEPT = 'application/pdf,image/jpeg,image/png'

const locale = (lang: Lang) => (lang === 'id' ? 'id-ID' : 'en-GB')

export function rupiah(value: number): string {
  return `Rp${value.toLocaleString('id-ID')}`
}

/** Tanggal saja (YYYY-MM-DD dari kolom DATE): diformat di UTC supaya tidak bergeser sehari. */
export function formatDate(value: string, lang: Lang): string {
  const d = new Date(value.length === 10 ? `${value}T00:00:00Z` : value)
  return d.toLocaleDateString(locale(lang), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** Deadline (TIMESTAMPTZ) ditampilkan dalam WIB, zona waktu panitia. */
export function formatDeadline(value: string, lang: Lang): string {
  const d = new Date(value)
  const text = d.toLocaleString(locale(lang), {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta',
  })
  return `${text} WIB`
}

/**
 * Batas Early Bird/pendaftaran di database bersifat eksklusif (00.00 WIB hari berikutnya).
 * Untuk tampilan dimundurkan satu menit, supaya pelatih membaca "15 Januari pukul 23.59 WIB"
 * dan tidak mengira tanggal 16 masih buka. Waktu tutup sebenarnya tidak berubah.
 */
export function lastMinuteOf(value: string): string {
  return new Date(new Date(value).getTime() - 60_000).toISOString()
}

/** Tanggal deadline singkat dalam WIB, mis. "31 Des 2026" (seperti di juklak). */
export function formatShortDeadline(value: string, lang: Lang): string {
  return new Date(value).toLocaleDateString(locale(lang), {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta',
  })
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Sama dengan ageOn() di backend: usia penuh pada tanggal acuan, dihitung dari string agar bebas zona waktu. */
export function ageOn(birthDate: string, referenceDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null
  const [by, bm, bd] = birthDate.split('-').map(Number)
  const [ry, rm, rd] = referenceDate.split('-').map(Number)
  let age = ry - by
  if (rm < bm || (rm === bm && rd < bd)) age -= 1
  return age
}

/** Cerminan isClassEligible() backend: hanya usia + gender. Backend tetap validasi ulang. */
export function isClassEligible(cls: EventClass, age: number, gender: number): boolean {
  if (cls.gender !== 0 && cls.gender !== gender) return false
  if (age < cls.min_age) return false
  if (cls.max_age !== null && age > cls.max_age) return false
  return true
}

/**
 * Alasan kenapa sebuah disiplin tak punya kelas untuk atlet ini (usia/gender).
 * Mengembalikan null bila ada kelas yang layak, atau usia/gender belum diisi.
 */
export function eligibilityReason(classes: EventClass[], age: number | null, gender: number, lang: Lang): string | null {
  if (age === null || gender === 0) return null
  if (classes.some((k) => isClassEligible(k, age, gender))) return null
  const forGender = classes.filter((k) => k.gender === 0 || k.gender === gender)
  if (forGender.length === 0) {
    return gender === 1
      ? (lang === 'id' ? 'Khusus Putri' : 'Female only')
      : (lang === 'id' ? 'Khusus Putra' : 'Male only')
  }
  const minAge = Math.min(...forGender.map((k) => k.min_age))
  if (age < minAge) return lang === 'id' ? `Minimal umur ${minAge} tahun` : `Minimum age ${minAge}`
  const maxAge = Math.max(...forGender.map((k) => k.max_age ?? -1))
  if (maxAge >= 0 && age > maxAge) return lang === 'id' ? `Maksimal umur ${maxAge} tahun` : `Maximum age ${maxAge}`
  return lang === 'id' ? 'Tidak ada kelas untuk usia ini' : 'No class for this age'
}

/**
 * Saran kelas dari berat badan (bawah eksklusif, atas inklusif, sama dengan master data).
 * Hanya saran: berat tidak membatasi pilihan karena kelas final ditentukan saat timbang resmi.
 */
export function suggestClass(classes: EventClass[], weight: number | null): EventClass | undefined {
  if (classes.length === 1) return classes[0]
  if (weight === null || !(weight > 0)) return undefined
  return classes.find(
    (k) => (k.min_weight === null || weight > k.min_weight) && (k.max_weight === null || weight <= k.max_weight),
  )
}

export function findPackage(packages: PricingPackage[], type: PricingType, count: number) {
  return packages.find((p) => p.pricing_type === type && p.category_count === count)
}

export function genderLabel(g: Gender, lang: Lang): string {
  if (g === 1) return lang === 'id' ? 'Putra' : 'Male'
  if (g === 2) return lang === 'id' ? 'Putri' : 'Female'
  return lang === 'id' ? 'Putra/Putri' : 'Mixed'
}

export function ageRangeLabel(min: number, max: number | null, lang: Lang): string {
  if (max === null) return lang === 'id' ? `${min}+ tahun` : `${min}+ yrs`
  // min_age 0 = tanpa batas bawah, ditulis seperti kelas berat: "-15 tahun" (sampai 15 tahun).
  if (min === 0) return lang === 'id' ? `-${max} tahun` : `up to ${max} yrs`
  return lang === 'id' ? `${min}–${max} tahun` : `${min}–${max} yrs`
}

export function pricingTypeLabel(t: PricingType, lang: Lang): string {
  if (t === PRICING_TYPE.EARLY_BIRD) return 'Early Bird'
  return lang === 'id' ? 'Normal' : 'Regular'
}

export function classLabel(k: EventClass, lang: Lang): string {
  const weight = k.name === 'Open' || /^[-+]\d/.test(k.name) ? `${k.name}${k.name === 'Open' ? '' : ' kg'}` : k.name
  return `${k.code} · ${genderLabel(k.gender, lang)} ${ageRangeLabel(k.min_age, k.max_age, lang)} · ${weight}`
}

/** Label berat kelas singkat untuk pill: "-60" -> "−60 kg", "Open" tetap. */
export function weightLabel(name: string): string {
  return /^[-+]\d/.test(name) ? `${name.replace(/^-/, '−')} kg` : name
}

export function periodLabel(p: Period, lang: Lang): { text: string; tone: 'open' | 'closed' } {
  if (p.open) {
    return {
      text: lang === 'id'
        ? `Pendaftaran dibuka · Harga ${pricingTypeLabel(p.pricingType, lang)}`
        : `Registration open · ${pricingTypeLabel(p.pricingType, lang)} pricing`,
      tone: 'open',
    }
  }
  if (p.reason === 'NOT_OPEN') return { text: lang === 'id' ? 'Pendaftaran belum dibuka' : 'Registration not open yet', tone: 'closed' }
  return { text: lang === 'id' ? 'Pendaftaran sudah ditutup' : 'Registration closed', tone: 'closed' }
}
