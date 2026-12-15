'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Check, Download, FileText, LayoutGrid, List, LogOut, Pencil, Plus, Printer, Search, Trash2, X } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { REGISTRATION_PATH, TOURNAMENT } from '@/lib/registration/event-info'
import {
  api, API_BASE, ApiError, errorMessage, EVENT_SLUG, setCsrfToken,
  type Athlete, type Declarations, type PublicEvent, type Roster, type SessionInfo,
} from '@/lib/registration/api'
import { ageOn, formatDeadline, genderLabel, periodLabel, PRICING_TYPE, pricingTypeLabel, rupiah, weightLabel } from '@/lib/registration/format'
import { Btn, DisciplineBadge, Eyebrow, inputClass, LoadingScreen, Modal, Notice, Pagination, Stat, Toast } from '@/components/registration/ui'
import AthleteForm from '@/components/registration/AthleteForm'
import ReceiptPanel from '@/components/registration/ReceiptPanel'
import ContactForm from '@/components/registration/ContactForm'
import FeeTable from '@/components/registration/FeeTable'
import DeadlineTimeline from '@/components/registration/DeadlineTimeline'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 10
// Pilihan tampilan daftar atlet disimpan di browser supaya pelatih tidak perlu memilih ulang tiap kali masuk.
const VIEW_KEY = 'shidokan.dojo.athlete-view'
type ListView = 'compact' | 'card'
const NO_DECL: Declarations = { documents: false, handbook: false, data_accuracy: false }

const DECL_ITEMS: { key: keyof Declarations; id: string; en: string }[] = [
  {
    key: 'documents',
    id: 'Seluruh atlet memiliki dokumen lengkap (Akta/KK atau KTP, nomor KTA, surat keterangan sehat, bukti asuransi misalnya BPJS Ketenagakerjaan, serta izin orang tua bermaterai Rp10.000 untuk atlet di bawah 18 tahun) dan dokumen asli akan dibawa saat registrasi ulang.',
    en: 'Every athlete has complete documents (birth certificate/family card or ID card, KTA number, health certificate, proof of insurance such as BPJS Ketenagakerjaan, and parental consent with Rp10,000 stamp duty for athletes under 18), and the originals will be brought to re-registration.',
  },
  {
    key: 'handbook',
    id: 'Saya dan para atlet tunduk pada Technical Handbook Samurai Dream Cup II 2027, membawa perlengkapan pelindung sesuai kategori dan usia, dan bersedia menandatangani surat pernyataan Pembebasan Kewajiban Tanggungan.',
    en: 'The athletes and I abide by the Samurai Dream Cup II 2027 Technical Handbook, will bring protective gear appropriate to category and age, and are willing to sign the Release of Liability statement.',
  },
  {
    key: 'data_accuracy',
    id: 'Data yang saya isi benar. Saya memahami panitia tidak menyediakan asuransi tambahan dan biaya dikembalikan penuh bila atlet tidak mendapat lawan.',
    en: 'The data I entered is accurate. I understand the organisers do not provide additional insurance and that fees are fully refunded if an athlete has no opponent.',
  },
]

/** Nilai kontak yang belum diisi panitia tersimpan sebagai "-"; jangan ditampilkan. */
const filled = (v: string | null | undefined) => !!v && v.trim() !== '' && v.trim() !== '-'

export default function DojoDashboardBody() {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const router = useRouter()

  const [roster, setRoster] = useState<Roster | null>(null)
  const [event, setEvent] = useState<PublicEvent | null>(null)
  const [loadError, setLoadError] = useState('')
  const [editing, setEditing] = useState<Athlete | 'new' | null>(null)
  const [editingContact, setEditingContact] = useState(false)
  const [deleting, setDeleting] = useState<Athlete | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState('')
  const [decl, setDecl] = useState<Declarations>(NO_DECL)
  const [declSaving, setDeclSaving] = useState(false)
  const [declError, setDeclError] = useState('')
  const [page, setPage] = useState(1)
  const [view, setView] = useState<ListView>('compact')
  const [query, setQuery] = useState('')
  const [discFilter, setDiscFilter] = useState('') // '' = semua disiplin
  const listRef = useRef<HTMLDivElement>(null)
  const clearFlash = useCallback(() => setFlash(''), [])

  const loadRoster = useCallback(async () => {
    try {
      const r = await api<Roster>('/dojo/dashboard')
      setRoster(r)
      setLoadError('')
      return r
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        router.replace(REGISTRATION_PATH)
        return null
      }
      setLoadError(errorMessage(err))
      return null
    }
  }, [router])

  useEffect(() => {
    ;(async () => {
      try {
        const s = await api<SessionInfo>('/auth/session')
        if (s.role !== 'DOJO') return router.replace(REGISTRATION_PATH)
        setCsrfToken(s.csrf_token)
      } catch {
        return router.replace(REGISTRATION_PATH)
      }
      const r = await loadRoster()
      try {
        setEvent(await api<PublicEvent>(`/events/${r?.event.slug ?? EVENT_SLUG}`))
      } catch (err) {
        setLoadError(errorMessage(err))
      }
    })()
  }, [loadRoster, router])

  // Dibaca setelah mount (bukan di useState) supaya HTML server dan client sama saat hydration.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY)
      if (saved === 'card' || saved === 'compact') setView(saved)
    } catch {
      // localStorage bisa diblokir (mode privat); pakai bawaan saja.
    }
  }, [])

  function changeView(v: ListView) {
    setView(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {
      // Gagal simpan tidak masalah; pilihan tetap berlaku sampai halaman ditutup.
    }
  }

  // Kalau pernyataan sudah pernah disetujui, tampilkan ketiga centang dalam keadaan tercentang.
  useEffect(() => {
    if (roster?.registration.declarations_accepted_at) {
      setDecl({ documents: true, handbook: true, data_accuracy: true })
    }
  }, [roster?.registration.declarations_accepted_at])

  async function saveDeclarations() {
    setDeclSaving(true)
    setDeclError('')
    try {
      await api('/dojo/declarations', { method: 'POST', json: decl })
      setFlash(tr('Pernyataan pelatih disimpan.', 'Coach declarations saved.'))
      await loadRoster()
    } catch (err) {
      setDeclError(errorMessage(err))
    } finally {
      setDeclSaving(false)
    }
  }

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {
      // Sesi mungkin sudah kedaluwarsa; tetap arahkan keluar.
    }
    setCsrfToken(null)
    router.replace(REGISTRATION_PATH)
  }

  async function confirmDelete() {
    if (!deleting) return
    setBusy(true)
    setDeleteError('')
    try {
      await api(`/dojo/athletes/${deleting.id}`, { method: 'DELETE', json: { version: deleting.version } })
      setFlash(tr(`${deleting.full_name} dihapus.`, `${deleting.full_name} removed.`))
      setDeleting(null)
      await loadRoster()
    } catch (err) {
      setDeleteError(errorMessage(err))
      if (err instanceof ApiError && err.code === 'STALE_VERSION') await loadRoster()
    } finally {
      setBusy(false)
    }
  }

  if (loadError && !roster) {
    return (
      <section className="mx-auto max-w-3xl px-4 pb-24 pt-40">
        <Notice tone="error" title={tr('Gagal memuat data', 'Failed to load data')}>{loadError}</Notice>
      </section>
    )
  }
  if (!roster || !event) return <div className="pt-32"><LoadingScreen label={tr('Memuat dashboard…', 'Loading dashboard…')} /></div>

  const isOpen = roster.event.period.open
  const period = periodLabel(roster.event.period, lang)

  // Pilihan disiplin diambil dari atlet yang sudah terdaftar, supaya filter tidak menampilkan disiplin yang hasilnya pasti kosong.
  const disciplines = new Map<string, { name: string; count: number }>()
  for (const a of roster.athletes) {
    for (const code of new Set(a.categories.map((c) => c.category_code))) {
      const name = a.categories.find((c) => c.category_code === code)!.category_name
      const d = disciplines.get(code)
      disciplines.set(code, { name, count: (d?.count ?? 0) + 1 })
    }
  }
  // Filter yang tersimpan bisa tidak berlaku lagi setelah atlet terakhir disiplin itu dihapus.
  const activeDisc = disciplines.has(discFilter) ? discFilter : ''
  const q = query.trim().toLowerCase()
  const filteredAthletes = roster.athletes.filter(
    (a) =>
      (!q || a.full_name.toLowerCase().includes(q)) &&
      (!activeDisc || a.categories.some((c) => c.category_code === activeDisc)),
  )
  const isFiltered = !!q || !!activeDisc
  const resetFilter = () => {
    setQuery('')
    setDiscFilter('')
    setPage(1)
  }

  // Pagination daftar atlet; halaman dijepit supaya tetap valid setelah atlet dihapus atau filter berubah.
  const totalPages = Math.max(1, Math.ceil(filteredAthletes.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pageStart = (currentPage - 1) * PAGE_SIZE
  const pagedAthletes = filteredAthletes.slice(pageStart, pageStart + PAGE_SIZE)
  const goToPage = (p: number) => {
    setPage(p)
    listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const subtitle = [
    filled(roster.dojo.coach_name) && roster.dojo.coach_name,
    filled(roster.dojo.city) && roster.dojo.city,
    filled(roster.dojo.phone) && roster.dojo.phone,
    filled(roster.dojo.email) && roster.dojo.email,
  ].filter(Boolean).join(' · ')
  // Email opsional; nama, WhatsApp, dan kota yang dibutuhkan panitia untuk menghubungi dojo.
  const contactComplete = filled(roster.dojo.coach_name) && filled(roster.dojo.phone) && filled(roster.dojo.city)

  return (
    <>
      <section className="relative isolate overflow-hidden">
        <div aria-hidden className="absolute inset-0 -z-10">
          <Image src="/images/samurai-dream-cup/poster-1.jpg" alt="" fill sizes="100vw" priority className="object-cover object-[center_30%] opacity-80" />
          {/* Kiri gelap supaya nama dojo terbaca, kanan poster terlihat; bawah memudar ke latar halaman. */}
          <div className="absolute inset-0 bg-linear-to-r from-background via-background/75 to-background/10" />
          <div className="absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-background to-transparent" />
        </div>
      <div className="mx-auto max-w-7xl px-4 pb-10 pt-32 sm:px-6 lg:px-8 lg:pt-36">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Eyebrow>{roster.event.name}</Eyebrow>
            <h1 className="font-display text-4xl font-bold uppercase leading-[1.05] sm:text-5xl">{roster.dojo.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              {subtitle && <p className="text-muted-foreground">{subtitle}</p>}
              <button
                type="button"
                onClick={() => setEditingContact(true)}
                className="inline-flex items-center gap-1 text-sm font-semibold text-crimson transition-colors hover:text-crimson-dark"
              >
                <Pencil size={13} /> {subtitle ? tr('Ubah kontak', 'Edit contact') : tr('Lengkapi kontak', 'Add contact')}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {/* Latar solid + border supaya terbaca di atas foto poster. */}
            <span
              className={cn(
                'inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold shadow-lg',
                isOpen ? 'bg-crimson text-white' : 'border border-white/15 bg-background/90 text-muted-foreground backdrop-blur-sm',
              )}
            >
              <span className={cn('size-1.5 rounded-full', isOpen ? 'animate-pulse bg-white' : 'bg-muted-foreground')} />
              {period.text}
            </span>
            {event.handbook && (
              <a
                href={`${API_BASE}/events/${roster.event.slug}/handbook`}
                download="Technical Handbook Samurai Dream Cup II 2027.pdf"
                className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-background/70 px-3 py-1.5 font-display text-xs font-semibold uppercase tracking-wider text-foreground backdrop-blur-sm transition-colors hover:border-crimson/50 hover:text-crimson"
              >
                <Download size={14} /> {tr('Unduh Juklak (PDF)', 'Download Handbook (PDF)')}
              </a>
            )}
            <Btn variant="ghost" size="sm" onClick={logout} className="bg-background/70 backdrop-blur-sm"><LogOut size={14} /> {tr('Keluar', 'Sign out')}</Btn>
          </div>
        </div>
        <DeadlineTimeline
          registrationStart={roster.event.registration_start}
          earlyBirdEnd={roster.event.early_bird_end}
          registrationEnd={roster.event.registration_end}
          weighInDate={TOURNAMENT.weighInDate}
          eventDate={roster.event.event_date}
          serverTime={roster.event.server_time}
        />
      </div>
      </section>

      <section className="mx-auto max-w-7xl space-y-8 px-4 pb-24 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Stat label={tr('Atlet', 'Athletes')} value={roster.totals.athletes} />
          <Stat label={tr('Disiplin', 'Disciplines')} value={roster.totals.disciplines} />
          <Stat label={tr('Total biaya', 'Total fee')} value={rupiah(roster.totals.registration_fee)} />
        </div>

        {loadError && <Notice tone="error">{loadError}</Notice>}

        {!isOpen && (
          <Notice tone="warning" title={period.text}>
            {tr('Data hanya bisa dilihat. Hubungi panitia bila ada perubahan.', 'Data is read-only. Contact the organisers for changes.')}
          </Notice>
        )}

        {/* Pernyataan pelatih — kotak tersendiri. Tidak mengunci tambah atlet atau upload bukti. */}
        {(() => {
          const accepted = !!roster.registration.declarations_accepted_at
          const allTicked = decl.documents && decl.handbook && decl.data_accuracy
          return (
            <div className={cn('rounded-lg border bg-card p-5 sm:p-6', accepted && 'border-crimson/25')}>
              <div className="flex items-start gap-3">
                {accepted && (
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-crimson text-white">
                    <Check size={16} strokeWidth={3} />
                  </span>
                )}
                <div className="min-w-0">
                  <h2 className="text-xl font-bold uppercase">{tr('Pernyataan Pelatih', 'Coach Declarations')}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {accepted
                      ? tr(`Disetujui ${formatDeadline(roster.registration.declarations_accepted_at!, lang)}.`, `Accepted on ${formatDeadline(roster.registration.declarations_accepted_at!, lang)}.`)
                      : tr('Mohon dibaca dan dicentang. Pernyataan ini terpisah dari pendaftaran atlet.', 'Please read and tick. These are separate from athlete registration.')}
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                {DECL_ITEMS.map((d) => (
                  <div key={d.key}>
                    <label className="flex cursor-pointer items-start gap-3 text-sm">
                      <input
                        type="checkbox"
                        checked={decl[d.key]}
                        disabled={accepted || !isOpen}
                        onChange={(e) => setDecl((p) => ({ ...p, [d.key]: e.target.checked }))}
                        className="mt-0.5 size-4 shrink-0 accent-crimson disabled:opacity-60"
                      />
                      <span className={decl[d.key] ? 'text-foreground' : 'text-muted-foreground'}>{lang === 'id' ? d.id : d.en}</span>
                    </label>
                    {/* Juklak diletakkan di pernyataan yang merujuknya, supaya dibaca sebelum dicentang.
                        Di luar <label> agar klik unduh tidak ikut mencentang. */}
                    {d.key === 'handbook' && event.handbook && (
                      <a
                        href={`${API_BASE}/events/${roster.event.slug}/handbook`}
                        download="Technical Handbook Samurai Dream Cup II 2027.pdf"
                        className="ml-7 mt-2.5 flex max-w-md items-center gap-3 rounded-lg border border-crimson/30 bg-crimson/5 px-3.5 py-2.5 transition-colors hover:border-crimson/60 hover:bg-crimson/10"
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-crimson/15 text-crimson">
                          <FileText size={18} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-foreground">Technical Handbook (PDF)</span>
                          <span className="block text-xs text-muted-foreground">
                            {tr('Mohon dibaca sebelum mencentang pernyataan ini.', 'Please read before ticking this declaration.')}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1.5 font-display text-xs font-semibold uppercase tracking-wider text-crimson">
                          <Download size={14} /> {tr('Unduh', 'Download')}
                        </span>
                      </a>
                    )}
                  </div>
                ))}
              </div>

              {declError && <Notice tone="error" className="mt-4">{declError}</Notice>}

              {!accepted && isOpen && (
                <div className="mt-4 flex justify-end">
                  <Btn onClick={saveDeclarations} loading={declSaving} disabled={!allTicked}>
                    {tr('Setujui pernyataan', 'Accept declarations')}
                  </Btn>
                </div>
              )}
            </div>
          )
        })()}

        {/* Kontak belum lengkap: form langsung di halaman (bukan modal) supaya pelatih tinggal mengisi. */}
        {isOpen && !contactComplete && (
          <div className="rounded-lg border border-crimson/40 bg-card p-5 sm:p-6">
            <h2 className="text-xl font-bold uppercase">{tr('Lengkapi Kontak Dojo', 'Complete Dojo Contact')}</h2>
            <p className="mb-5 mt-1 text-sm text-muted-foreground">
              {tr(
                'Isi nama instruktur, nomor WhatsApp, dan kota supaya panitia bisa menghubungi Anda.',
                'Fill in the instructor name, WhatsApp number, and city so the organisers can reach you.',
              )}
            </p>
            <ContactForm
              endpoint="/dojo/profile"
              initial={{ coach_name: roster.dojo.coach_name, phone: roster.dojo.phone, email: roster.dojo.email, city: roster.dojo.city }}
              requireMain
              onSaved={async () => {
                setFlash(tr('Kontak dojo disimpan.', 'Dojo contact saved.'))
                await loadRoster()
              }}
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-3">
          {/* Daftar atlet */}
          <div ref={listRef} className="scroll-mt-28 lg:col-span-2">
            <div className="mb-5 flex items-end justify-between gap-4">
              <div>
                <h2 className="font-display text-3xl font-bold uppercase">{tr('Daftar Atlet', 'Athletes')}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {roster.athletes.length} {tr('atlet terdaftar', roster.athletes.length === 1 ? 'athlete registered' : 'athletes registered')}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {roster.athletes.length > 0 && (
                  <div role="group" aria-label={tr('Tampilan daftar', 'List view')} className="flex rounded-md border border-white/10 p-0.5">
                    {([
                      ['compact', List, tr('Ringkas', 'Compact')],
                      ['card', LayoutGrid, tr('Kartu', 'Cards')],
                    ] as const).map(([v, Icon, label]) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => changeView(v)}
                        aria-pressed={view === v}
                        title={label}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-semibold transition-colors',
                          view === v ? 'bg-white/10 text-foreground' : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <Icon size={14} /> <span className="hidden sm:inline">{label}</span>
                      </button>
                    ))}
                  </div>
                )}
                {isOpen && (
                  <Btn onClick={() => { setFlash(''); setEditing('new') }} className="shadow-[0_8px_24px_-8px] shadow-crimson/60">
                    <Plus size={16} /> {tr('Tambah atlet', 'Add athlete')}
                  </Btn>
                )}
              </div>
            </div>

            {roster.athletes.length === 0 ? (
              <div className="rounded-lg border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
                {tr('Belum ada atlet terdaftar.', 'No athletes registered yet.')}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="relative sm:w-64">
                    <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => { setQuery(e.target.value); setPage(1) }}
                      placeholder={tr('Cari nama atlet…', 'Search athlete name…')}
                      aria-label={tr('Cari nama atlet', 'Search athlete name')}
                      className={cn(inputClass, 'py-2 pl-9')}
                    />
                  </div>
                  {disciplines.size > 1 && (
                    <div role="group" aria-label={tr('Filter disiplin', 'Discipline filter')} className="flex flex-wrap gap-1.5">
                      {[['', { name: tr('Semua', 'All'), count: roster.athletes.length }] as const, ...disciplines].map(([code, d]) => (
                        <button
                          key={code || 'all'}
                          type="button"
                          onClick={() => { setDiscFilter(code); setPage(1) }}
                          aria-pressed={activeDisc === code}
                          className={cn(
                            'rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
                            activeDisc === code
                              ? 'border-crimson bg-crimson/15 text-foreground'
                              : 'border-white/10 text-muted-foreground hover:border-white/25 hover:text-foreground',
                          )}
                        >
                          {d.name} <span className="tabular-nums opacity-70">{d.count}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Dekat daftar atlet supaya pelatih menemukannya saat memeriksa peserta. Selalu mencetak semua atlet, bukan hasil filter. */}
                <div className="flex justify-end">
                  <Link
                    href={`${REGISTRATION_PATH}/dojo/cetak`}
                    className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-background/70 px-3 py-1.5 font-display text-xs font-semibold uppercase tracking-wider text-foreground transition-colors hover:border-crimson/50 hover:text-crimson"
                  >
                    <Printer size={14} /> {tr('Cetak daftar peserta (PDF)', 'Print participant list (PDF)')}
                  </Link>
                </div>

                {filteredAthletes.length === 0 && (
                  <div className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
                    {tr('Tidak ada atlet yang cocok dengan filter.', 'No athletes match the filter.')}{' '}
                    <button type="button" onClick={resetFilter} className="inline-flex items-center gap-1 font-semibold text-crimson hover:text-crimson-dark">
                      <X size={13} /> {tr('Hapus filter', 'Clear filter')}
                    </button>
                  </div>
                )}

                {view === 'compact' && pagedAthletes.length > 0 && (
                  <ul className="divide-y divide-white/10 overflow-hidden rounded-xl border border-white/10 bg-card">
                    {pagedAthletes.map((a) => {
                      const age = ageOn(a.birth_date, roster.event.age_reference_date)
                      const meta = [
                        genderLabel(a.gender, lang),
                        age != null ? `${age} ${tr('th', 'yrs')}` : null,
                        `${a.weight} kg`,
                        a.tshirt_size ? `${tr('Kaos', 'Shirt')} ${a.tshirt_size}` : null,
                      ].filter(Boolean).join(' · ')
                      return (
                        <li key={a.id} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-white/3 sm:px-5">
                          <div className="flex min-w-0 flex-1 flex-col gap-1.5 md:flex-row md:items-center md:gap-4">
                            <div className="min-w-0 md:w-56 md:shrink-0">
                              {/* Nama dibiarkan turun baris (tidak dipotong) supaya nama panjang tetap terbaca lengkap. */}
                              <p className="font-semibold uppercase leading-snug wrap-break-word">{a.full_name}</p>
                              <p className="text-xs text-muted-foreground">{meta}</p>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {a.categories.map((c) => (
                                <DisciplineBadge key={c.id} discipline={c.category_code}>
                                  <span title={`${c.class_code} · ${c.class_name}`}>{c.category_name} {weightLabel(c.class_name)}</span>
                                </DisciplineBadge>
                              ))}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="font-display font-bold tabular-nums">{rupiah(a.package.fee)}</p>
                            <p className="text-xs text-muted-foreground">{pricingTypeLabel(a.package.pricing_type, lang)}</p>
                          </div>
                          {isOpen && (
                            <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                              <button
                                type="button"
                                onClick={() => { setFlash(''); setEditing(a) }}
                                aria-label={tr(`Ubah ${a.full_name}`, `Edit ${a.full_name}`)}
                                title={tr('Ubah atlet', 'Edit athlete')}
                                className="rounded-md border p-2 text-muted-foreground transition-colors hover:border-white/30 hover:text-foreground"
                              >
                                <Pencil size={14} />
                              </button>
                              {/* Hapus tetap samar; warna merah muncul saat hover supaya tidak terpencet. */}
                              <button
                                type="button"
                                onClick={() => { setDeleteError(''); setDeleting(a) }}
                                aria-label={tr(`Hapus ${a.full_name}`, `Remove ${a.full_name}`)}
                                title={tr('Hapus atlet', 'Remove athlete')}
                                className="rounded-md border p-2 text-muted-foreground transition-colors hover:border-crimson/40 hover:bg-crimson/10 hover:text-crimson"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
                {view === 'card' && pagedAthletes.map((a) => {
                  const age = ageOn(a.birth_date, roster.event.age_reference_date)
                  return (
                    <article
                      key={a.id}
                      className="group rounded-xl border border-white/10 bg-linear-to-b from-white/3 to-transparent p-5 shadow-[0_10px_30px_-15px_rgba(0,0,0,0.8)] transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-white/20 sm:px-7 sm:py-6"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <h3 className="truncate text-xl font-bold leading-tight sm:text-2xl">{a.full_name}</h3>
                          <p className="mt-2 flex flex-wrap items-center gap-x-2.5 text-sm text-muted-foreground">
                            {[
                              genderLabel(a.gender, lang),
                              age != null ? `${age} ${tr('tahun', 'yrs')}` : null,
                              `${a.weight} kg`,
                              a.tshirt_size ? `${tr('Kaos', 'Shirt')} ${a.tshirt_size}` : null,
                            ]
                              .filter(Boolean)
                              .map((item, i) => (
                                <span key={i} className="inline-flex items-center gap-2.5">
                                  {i > 0 && <span aria-hidden className="size-1 rounded-full bg-muted-foreground/60" />}
                                  {item}
                                </span>
                              ))}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-display text-xl font-bold tabular-nums sm:text-2xl">{rupiah(a.package.fee)}</p>
                          <p className={cn('mt-0.5 text-sm', a.package.pricing_type === PRICING_TYPE.EARLY_BIRD ? 'text-muted-foreground' : 'text-muted-foreground/70')}>
                            {pricingTypeLabel(a.package.pricing_type, lang)}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2">
                        {a.categories.map((c) => (
                          <DisciplineBadge key={c.id} discipline={c.category_code}>
                            <span title={`${c.class_code} · ${c.class_name}`}>{c.category_name} {weightLabel(c.class_name)}</span>
                          </DisciplineBadge>
                        ))}
                      </div>
                      {isOpen && (
                        <div className="mt-6 flex items-center justify-between gap-3 border-t border-white/10 pt-4">
                          <Btn size="sm" variant="ghost" onClick={() => { setFlash(''); setEditing(a) }} className="normal-case tracking-normal text-foreground/85">
                            <Pencil size={14} /> {tr('Ubah', 'Edit')}
                          </Btn>
                          {/* Hapus tetap samar; warna merah muncul saat hover supaya tidak terpencet. */}
                          <button
                            type="button"
                            onClick={() => { setDeleteError(''); setDeleting(a) }}
                            aria-label={tr('Hapus', 'Delete')}
                            title={tr('Hapus atlet', 'Remove athlete')}
                            className="rounded-md border p-2 text-muted-foreground transition-colors hover:border-crimson/40 hover:bg-crimson/10 hover:text-crimson"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      )}
                    </article>
                  )
                })}
                {filteredAthletes.length > 0 && (
                  <div className="pt-3">
                    <Pagination
                      page={currentPage}
                      totalPages={totalPages}
                      onChange={goToPage}
                      summary={
                        isFiltered
                          ? tr(
                              `Menampilkan ${pageStart + 1}–${pageStart + pagedAthletes.length} dari ${filteredAthletes.length} atlet hasil filter (total ${roster.athletes.length})`,
                              `Showing ${pageStart + 1}–${pageStart + pagedAthletes.length} of ${filteredAthletes.length} filtered athletes (${roster.athletes.length} total)`,
                            )
                          : tr(
                              `Menampilkan ${pageStart + 1}–${pageStart + pagedAthletes.length} dari ${roster.athletes.length} atlet`,
                              `Showing ${pageStart + 1}–${pageStart + pagedAthletes.length} of ${roster.athletes.length} athletes`,
                            )
                      }
                    />
                  </div>
                )}
              </div>
            )}

            {roster.totals.by_tier.length > 0 && (
              <div className="mt-6 rounded-lg border bg-card p-5 text-sm">
                <p className="mb-3 font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">{tr('Rincian biaya', 'Fee breakdown')}</p>
                <ul className="space-y-2">
                  {roster.totals.by_tier.map((t) => (
                    <li key={`${t.pricing_type}-${t.category_count}`} className="flex justify-between gap-4">
                      <span className="text-muted-foreground">
                        {pricingTypeLabel(t.pricing_type, lang)} · {t.category_count} {tr('disiplin', 'disc.')} × {t.athletes} {tr('atlet', 'athl.')}
                      </span>
                      <span className="tabular-nums">{rupiah(t.price * t.athletes)}</span>
                    </li>
                  ))}
                  <li className="flex justify-between gap-4 border-t border-white/5 pt-2 font-semibold">
                    <span>{tr('Total', 'Total')}</span>
                    <span className="tabular-nums text-crimson">{rupiah(roster.totals.registration_fee)}</span>
                  </li>
                </ul>
              </div>
            )}

            {/* Daftar harga (hanya terlihat setelah login pelatih) */}
            <div className="mt-12">
              <FeeTable packages={event.packages} period={roster.event.period} earlyBirdEnd={roster.event.early_bird_end} />
            </div>
          </div>

          {/* Pembayaran */}
          <div>
            <div className="lg:sticky lg:top-28">
              <h2 className="mb-4 font-display text-3xl font-bold uppercase">{tr('Pembayaran', 'Payment')}</h2>
              <ReceiptPanel
                receipts={roster.receipts}
                paymentInstructions={roster.event.payment_instructions}
                totalFee={roster.totals.registration_fee}
                canEdit={isOpen}
                onChanged={loadRoster}
              />
            </div>
          </div>
        </div>
      </section>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? tr('Tambah Atlet', 'Add Athlete') : tr('Ubah Atlet', 'Edit Athlete')}
        wide
      >
        {editing !== null && (
          <AthleteForm
            key={editing === 'new' ? 'new' : `${editing.id}-${editing.version}`}
            event={event}
            athlete={editing === 'new' ? undefined : editing}
            onCancel={() => setEditing(null)}
            onStale={loadRoster}
            onSaved={async () => {
              setFlash(editing === 'new' ? tr('Atlet berhasil didaftarkan.', 'Athlete registered.') : tr('Perubahan disimpan.', 'Changes saved.'))
              setEditing(null)
              await loadRoster()
            }}
          />
        )}
      </Modal>

      <Modal open={editingContact} onClose={() => setEditingContact(false)} title={tr('Kontak Dojo', 'Dojo Contact')} wide>
        <ContactForm
          endpoint="/dojo/profile"
          initial={{ coach_name: roster.dojo.coach_name, phone: roster.dojo.phone, email: roster.dojo.email, city: roster.dojo.city }}
          onCancel={() => setEditingContact(false)}
          onSaved={async () => {
            setFlash(tr('Kontak dojo disimpan.', 'Dojo contact saved.'))
            setEditingContact(false)
            await loadRoster()
          }}
        />
      </Modal>

      <Modal open={deleting !== null} onClose={() => setDeleting(null)} title={tr('Hapus Atlet', 'Remove Athlete')}>
        <p className="mb-6 text-sm text-muted-foreground">
          {tr('Hapus', 'Remove')} <strong className="text-foreground">{deleting?.full_name}</strong>{' '}
          {tr('dari pendaftaran? Tindakan ini tidak bisa dibatalkan.', 'from the registration? This cannot be undone.')}
        </p>
        {/* Selalu tampil: ada/tidaknya bukti unggahan tidak menjamin status pembayaran (dicek panitia). */}
        <Notice tone="warning" className="mb-6">
          {tr('Biaya yang sudah ditransfer tidak dapat dikembalikan.', 'Fees already transferred are non-refundable.')}
        </Notice>
        {deleteError && <Notice tone="error" className="mb-4">{deleteError}</Notice>}
        <div className="flex justify-end gap-3">
          <Btn variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>{tr('Batal', 'Cancel')}</Btn>
          <Btn variant="primary" onClick={confirmDelete} loading={busy}>{tr('Hapus', 'Remove')}</Btn>
        </div>
      </Modal>

      <Toast message={flash} onDone={clearFlash} />
    </>
  )
}
