// Hanya dipakai dari Server Component (page.tsx); jangan diimpor dari komponen 'use client'.
import type { PublicEvent } from './api'

/**
 * Ambil data event publik di server (Next.js) supaya halaman pendaftaran langsung tampil lengkap,
 * tanpa menunggu JavaScript lalu memanggil API dari browser.
 *
 * BACKEND_URL dibaca saat runtime: alamat backend yang bisa dijangkau dari proses/container Next.js
 * (mis. http://10.43.200.40:4000). Gagal/timeout -> null, dan halaman kembali mengambil data di browser
 * seperti sebelumnya, jadi tidak pernah membuat halaman rusak.
 */
export async function fetchPublicEvent(slug: string): Promise<PublicEvent | null> {
  const base = process.env.BACKEND_URL ?? 'http://127.0.0.1:4000'
  try {
    const res = await fetch(`${base}/events/${encodeURIComponent(slug)}`, {
      // Data event jarang berubah; status periode tetap diperbarui di browser setelah halaman tampil.
      next: { revalidate: 30 },
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) return null
    return (await res.json()) as PublicEvent
  } catch {
    return null
  }
}
