'use client'

import { Check } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { formatDeadline, lastMinuteOf } from '@/lib/registration/format'
import { cn } from '@/lib/utils'

const DAY = 86_400_000

type Props = {
  registrationStart: string
  earlyBirdEnd: string
  registrationEnd: string
  /** Hari timbang & technical meeting (YYYY-MM-DD). */
  weighInDate: string
  /** Kolom DATE (YYYY-MM-DD). */
  eventDate: string
  /** Waktu server, bukan jam perangkat, supaya tahap tidak salah bila jam HP pelatih keliru. */
  serverTime: string
  /** Mis. "mt-0" bila diletakkan di dalam container yang sudah mengatur jarak. */
  className?: string
}

/** Tanggal saja (YYYY-MM-DD) dianggap mulai 00.00 WIB. */
const startOfDayWib = (d: string) => (d.length === 10 ? `${d}T00:00:00+07:00` : d)

/**
 * Garis waktu: Dibuka → Early Bird berakhir → Ditutup → Timbang & TM → Pertandingan,
 * dengan hitung mundur ke tenggat berikutnya dan penanda hari ini.
 */
export default function DeadlineTimeline({ registrationStart, earlyBirdEnd, registrationEnd, weighInDate, eventDate, serverTime, className }: Props) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const loc = lang === 'id' ? 'id-ID' : 'en-GB'
  const shortDate = (v: string, year: boolean) =>
    new Date(v).toLocaleDateString(loc, { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }), timeZone: 'Asia/Jakarta' })

  const now = new Date(serverTime).getTime()
  // Batas Early Bird & pendaftaran eksklusif (00.00 WIB hari berikutnya) → tampil sebagai hari terakhir 23.59.
  const shown = [registrationStart, lastMinuteOf(earlyBirdEnd), lastMinuteOf(registrationEnd), startOfDayWib(weighInDate), startOfDayWib(eventDate)]
  const points = [registrationStart, earlyBirdEnd, registrationEnd, startOfDayWib(weighInDate), startOfDayWib(eventDate)].map((v) => new Date(v).getTime())
  const segments = points.length - 1

  // Tahap = segmen yang sedang berjalan: 0 Early Bird, 1 harga normal, 2 menunggu timbang,
  // 3 hari timbang & TM, 4 (= segments) pertandingan sudah dimulai.
  const nextIdx = points.slice(1).findIndex((t) => now < t)
  const stage = nextIdx === -1 ? segments : nextIdx
  const frac = stage < segments ? Math.min(1, Math.max(0, (now - points[stage]) / (points[stage + 1] - points[stage]))) : 0
  // Tiap tahap diberi lebar sama (bukan sebanding durasi) supaya label tanggal tidak berdempetan.
  const progress = stage === segments ? 100 : ((stage + frac) / segments) * 100
  // Posisi titik "Hari ini": sama dengan ujung progres, tapi dijaga minimal 22px dari lingkaran tahap
  // di kiri-kanannya supaya tidak menempel/tertutup saat hari ini dekat sebuah tanggal (mis. sehari setelah dibuka).
  const segStart = (stage / segments) * 100
  const segEnd = ((stage + 1) / segments) * 100
  const markerLeft = `clamp(calc(${segStart}% + 22px), ${progress}%, calc(${segEnd}% - 22px))`

  const nodes = [
    { short: tr('Dibuka', 'Opens'), full: tr('Pendaftaran dibuka', 'Registration opens') },
    { short: 'Early Bird', full: tr('Early Bird berakhir', 'Early Bird ends') },
    { short: tr('Ditutup', 'Closes'), full: tr('Pendaftaran ditutup', 'Registration closes') },
    { short: tr('Timbang & TM', 'Weigh-in & TM'), full: tr('Timbang & technical meeting', 'Weigh-in & technical meeting') },
    { short: tr('Tanding', 'Match day'), full: tr('Hari pertandingan', 'Match day') },
  ]
  const stageName = [
    tr('Tahap Early Bird', 'Early Bird period'),
    tr('Tahap harga normal', 'Normal price period'),
    tr('Pendaftaran ditutup', 'Registration closed'),
    tr('Hari timbang & TM', 'Weigh-in & TM day'),
    tr('Pertandingan selesai', 'Tournament held'),
  ][stage]

  // Tenggat berikutnya untuk hitung mundur besar di kanan.
  const next = stage < segments ? stage + 1 : null
  const daysLeft = next != null ? Math.max(0, Math.ceil((points[next] - now) / DAY)) : 0
  const nextWhen = next != null ? (next === 1 || next === 2 ? formatDeadline(shown[next], lang) : shortDate(shown[next], true)) : ''

  // Garis dari tengah kolom pertama ke tengah kolom terakhir: setengah lebar satu kolom di tiap sisi.
  const inset = `${50 / nodes.length}%`

  return (
    <div
      className={cn(
        'relative mt-6 overflow-hidden rounded-xl border border-white/10 bg-linear-to-br from-white/6 via-background/80 to-background/90 p-5 shadow-[0_24px_60px_-30px_rgba(0,0,0,0.9)] backdrop-blur-md sm:p-6',
        className,
      )}
    >
      {/* Aksen: garis tipis merah di atas dan cahaya samar di pojok. */}
      <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-crimson/70 to-transparent" />
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 size-56 rounded-full bg-crimson/15 blur-3xl" />

      <div className="relative flex items-start justify-between gap-4">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-2 rounded-full border border-crimson/40 bg-crimson/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-crimson">
            <span className="relative flex size-1.5">
              {stage < segments && <span className="absolute inline-flex size-full rounded-full bg-crimson opacity-75 motion-safe:animate-ping" />}
              <span className="relative inline-flex size-1.5 rounded-full bg-crimson" />
            </span>
            {stageName}
          </span>
          {next != null ? (
            <>
              <p className="mt-3 font-display text-xl font-bold uppercase leading-tight sm:text-2xl">{nodes[next].full}</p>
              <p className="mt-1 text-sm text-muted-foreground">{nextWhen}</p>
            </>
          ) : (
            <p className="mt-3 font-display text-xl font-bold uppercase leading-tight sm:text-2xl">
              {tr('Terima kasih atas partisipasinya', 'Thank you for taking part')}
            </p>
          )}
        </div>
        {next != null && (
          <div className="shrink-0 text-right">
            <p className="font-display text-5xl font-bold leading-none tabular-nums text-foreground drop-shadow-[0_0_18px_rgba(220,38,38,0.35)] sm:text-6xl">
              {daysLeft}
            </p>
            <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">{tr('hari lagi', 'days left')}</p>
          </div>
        )}
      </div>

      <div className="relative mt-10">
        <div className="absolute top-2 h-1 rounded-full bg-white/10" style={{ left: inset, right: inset }}>
          <div
            className="h-full rounded-full bg-linear-to-r from-crimson-dark to-crimson shadow-[0_0_12px_rgba(220,38,38,0.6)]"
            style={{ width: `${progress}%` }}
          />
        </div>

        <ol className="relative grid grid-cols-5">
          {nodes.map((n, i) => {
            const reached = now >= points[i]
            const isNext = i === next
            return (
              <li key={n.full} className="flex flex-col items-center px-0.5 text-center">
                <span
                  className={cn(
                    'relative flex size-5 items-center justify-center rounded-full',
                    reached && 'bg-crimson text-white shadow-[0_0_10px_rgba(220,38,38,0.5)]',
                    isNext && 'border-2 border-crimson bg-background',
                    !reached && !isNext && 'border-2 border-white/20 bg-background',
                  )}
                >
                  {reached && <Check size={11} strokeWidth={3.5} />}
                  {isNext && <span className="size-1.5 rounded-full bg-crimson" />}
                </span>
                <span className="mt-2.5 text-[10px] font-semibold uppercase leading-tight tracking-wider text-muted-foreground sm:text-[11px]">
                  <span className="sm:hidden">{n.short}</span>
                  <span className="hidden sm:inline">{n.full}</span>
                </span>
                <span
                  className={cn(
                    'mt-1 font-display text-xs font-semibold tabular-nums sm:text-base',
                    isNext ? 'text-crimson' : reached ? 'text-foreground/55' : 'text-foreground/85',
                  )}
                >
                  {/* Tahun disembunyikan di HP supaya lima tanggal muat satu baris. */}
                  <span className="sm:hidden">{shortDate(shown[i], false)}</span>
                  <span className="hidden sm:inline">{shortDate(shown[i], true)}</span>
                </span>
              </li>
            )
          })}
        </ol>

        {/* Penanda hari ini di lapisan sendiri, SETELAH daftar tahap: kalau di dalam garis, lingkaran tahap
            (digambar sesudahnya) menutupinya saat hari ini dekat sebuah tanggal. Garis tetap di belakang lingkaran. */}
        {stage < segments && (
          <div className="pointer-events-none absolute top-2 z-10 h-1" style={{ left: inset, right: inset }}>
            <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: markerLeft }}>
              <span className="absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-crimson px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white shadow-lg">
                {tr('Hari ini', 'Today')}
              </span>
              <span className="block size-3.5 rounded-full border-2 border-white bg-crimson shadow-[0_0_0_4px_rgba(220,38,38,0.25)]" />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
