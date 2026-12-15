// Klien API pendaftaran turnamen.
// Semua request lewat /api (same-origin) supaya cookie sesi HttpOnly dari backend ikut terkirim
// tanpa perlu CORS. Di local, /api diteruskan Next ke backend (lihat next.config.mjs);
// di staging/production sebaiknya Nginx yang meneruskan /api ke backend.

export const API_BASE = '/api'
export const EVENT_SLUG = process.env.NEXT_PUBLIC_EVENT_SLUG ?? 'samurai-dream-cup-ii-2027'

// ===== Tipe data (mengikuti respons backend) =====

export type Gender = 0 | 1 | 2
export type PricingType = 1 | 2

export type Period =
  | { open: true; pricingType: PricingType }
  | { open: false; reason: 'NOT_OPEN' | 'CLOSED' }

export interface EventClass {
  id: string
  event_category_id: string
  code: string
  name: string
  gender: Gender
  min_age: number
  max_age: number | null
  min_weight: number | null
  max_weight: number | null
}

export interface EventCategory {
  id: string
  code: string
  name: string
  classes: EventClass[]
}

export interface PricingPackage {
  id: string
  pricing_type: PricingType
  category_count: number
  price: number
  includes_tshirt: boolean
}

export interface PublicEvent {
  id: string
  name: string
  slug: string
  event_date: string
  registration_start: string
  registration_end: string
  early_bird_end: string
  age_reference_date: string
  payment_instructions: string
  server_time: string
  period: Period
  categories: EventCategory[]
  packages: PricingPackage[]
  dojos: { id: string; name: string; city: string }[]
  handbook: { updated_at: string } | null
}

export interface Declarations {
  documents: boolean
  handbook: boolean
  data_accuracy: boolean
}

export interface AthleteCategory {
  id: string
  event_category_id: string
  category_code: string
  category_name: string
  event_class_id: string
  class_code: string
  class_name: string
}

export interface Athlete {
  id: string
  full_name: string
  birth_date: string
  gender: 1 | 2
  weight: number
  kta_number: string | null
  tshirt_size: string | null
  version: number
  created_at: string
  updated_at: string
  package: {
    id: string
    pricing_type: PricingType
    category_count: number
    fee: number
    includes_tshirt: boolean
  }
  categories: AthleteCategory[]
}

export interface Receipt {
  id: string
  file_name: string
  mime_type: string
  size_bytes: number
  created_at: string
  /** Terisi bila pelatih menghapusnya (soft delete). Hanya muncul di tampilan panitia. */
  deleted_at?: string | null
}

export interface Roster {
  event: {
    id: string
    name: string
    slug: string
    event_date: string
    registration_start: string
    registration_end: string
    early_bird_end: string
    age_reference_date: string
    payment_instructions: string
    server_time: string
    period: Period
  }
  dojo: { id: string; dojo_code: string; name: string; city: string; coach_name: string; phone: string; email: string }
  registration: { id: string; version: number; access_enabled: boolean; declarations_accepted_at: string | null }
  athletes: Athlete[]
  receipts: Receipt[]
  totals: {
    athletes: number
    disciplines: number
    registration_fee: number
    by_tier: { pricing_type: PricingType; category_count: number; price: number; athletes: number }[]
  }
}

/** GET /events/:slug/stats. Di bawah ambang (5 dojo atau 30 atlet) backend hanya mengirim visible=false. */
export type EventStats =
  | { visible: false; updated_at: string }
  | {
      visible: true
      dojo_count: number
      athlete_count: number
      disciplines: { code: string; name: string; athletes: number }[]
      dojos: { name: string; city: string | null; athletes: number }[]
      updated_at: string
    }

export interface SessionInfo {
  role: 'DOJO' | 'ADMIN'
  csrf_token: string
  expires_at: string
  scope: Record<string, string | number>
}

export interface Quote {
  previous_fee: number | null
  new_fee: number
  difference: number | null
  pricing_type: PricingType
  normal_reprice_warning?: boolean
}

export interface AdminDojoRow {
  dojo_registration_id: string
  dojo_id: string
  dojo_code: string
  name: string
  city: string
  coach_name: string
  phone: string
  access_enabled: boolean
  declarations_accepted_at: string | null
  athletes: number
  disciplines: number
  registration_fee: number
  receipts: number
}

// ===== Fetch wrapper =====

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message)
  }
}

// Token CSRF hanya disimpan di memori: hilang saat tab ditutup, lalu diambil ulang dari /auth/session.
let csrfToken: string | null = null
export function setCsrfToken(token: string | null) {
  csrfToken = token
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init
  const method = (rest.method ?? 'GET').toUpperCase()
  const h = new Headers(headers)
  if (json !== undefined) h.set('Content-Type', 'application/json')
  if (method !== 'GET' && csrfToken) h.set('X-CSRF-Token', csrfToken)

  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...rest,
      method,
      headers: h,
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      credentials: 'same-origin',
      cache: 'no-store',
    })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Tidak bisa terhubung ke server. Periksa koneksi internet.')
  }

  const text = await res.text()
  let data: any = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // Respons bukan JSON (mis. halaman error proxy): tetap dilaporkan sebagai error umum.
  }
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.code ?? 'ERROR',
      data?.message ?? (res.status >= 500 ? 'Server sedang bermasalah, coba lagi.' : 'Permintaan gagal.'),
      data?.details,
    )
  }
  return data as T
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  return 'Terjadi kesalahan tak terduga.'
}

/** UUID untuk idempotency: dibuat sekali per form, dipakai ulang saat retry. */
export function newId(): string {
  // crypto.randomUUID hanya ada di secure context (HTTPS/localhost); akses via IP LAN butuh fallback.
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
