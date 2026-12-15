// Info kejuaraan untuk highlight di beranda/navbar.
// Sengaja statis (tidak memanggil backend) supaya beranda tetap tampil walau API mati.
// Sumber: Technical Handbook Samurai Dream Cup II 2027 + backend/src/db/master-data.ts. Ubah keduanya bersamaan.

/** Rute portal pendaftaran; harus sama dengan nama folder di app/. /pendaftaran diarahkan ke sini (next.config.mjs). */
export const REGISTRATION_PATH = '/samurai-dream-cup-ii-2027'

export const TOURNAMENT = {
  name: 'Samurai Dream Cup II',
  year: '2027',
  href: REGISTRATION_PATH,
  eventDate: { id: 'Minggu, 24 Januari 2027', en: 'Sunday, 24 January 2027' },
  venue: 'Trans Icon Mall Surabaya',
  venueAddress: 'Jl. Ahmad Yani No. 260, Siwalankerto, Wonocolo, Surabaya',
  weighIn: { id: 'Sabtu, 23 Januari 2027', en: 'Saturday, 23 January 2027' },
  // Tanggal yang sama dengan weighIn, untuk dihitung di garis waktu dashboard. Belum ada di database.
  weighInDate: '2027-01-23',
  disciplines: ['Kumite', 'Kata', 'Kickboxing'],
  // Poster resmi panitia (JPG asli 1200x1600, rasio 3:4). Jangan dikompres ulang: Next sudah mengubahnya ke WebP
  // sesuai ukuran layar, dan kompresi ganda membuat detail poster pecah.
  // Slide di highlight beranda. Foto landscape (venue) dipotong ke bingkai 3:4 di tengah: panggung & matras.
  posters: [
    { src: '/images/samurai-dream-cup/poster-1.jpg', kind: 'poster' },
    { src: '/images/samurai-dream-cup/poster-2.jpg', kind: 'poster' },
    { src: '/images/samurai-dream-cup/venue.jpg', kind: 'venue' },
  ],
  // Instant UTC sama dengan seed: batas eksklusif, 00.00 WIB hari berikutnya.
  earlyBirdEnd: '2026-12-31T17:00:00Z',
  registrationEnd: '2027-01-15T17:00:00Z',
  // Highlight disembunyikan setelah hari pertandingan selesai (25 Jan 00.00 WIB).
  hideAfter: '2027-01-24T17:00:00Z',
} as const

export type TournamentPhase = 'early-bird' | 'normal' | 'closed' | 'over'

export function tournamentPhase(now: Date = new Date()): TournamentPhase {
  const t = now.getTime()
  if (t >= Date.parse(TOURNAMENT.hideAfter)) return 'over'
  if (t >= Date.parse(TOURNAMENT.registrationEnd)) return 'closed'
  if (t >= Date.parse(TOURNAMENT.earlyBirdEnd)) return 'normal'
  return 'early-bird'
}
