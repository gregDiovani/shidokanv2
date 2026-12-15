'use client'

import { useLanguage } from '@/lib/i18n'
import { formatDate, formatDeadline, formatShortDeadline, lastMinuteOf } from '@/lib/registration/format'
import { cn } from '@/lib/utils'

const DAY = 86_400_000

type Props = {
  registrationStart: string
  earlyBirdEnd: string
  registrationEnd: string
  /** Kolom DATE (YYYY-MM-DD). */
  eventDate: string
  /** Waktu server, bukan jam perangkat, supaya tahap tidak salah bila jam HP pelatih keliru. */
  serverTime: string
}

/** Garis waktu pendaftaran: Dibuka → Early Bird berakhir → Ditutup → Hari pertandingan, dengan penanda hari ini. */
export default function DeadlineTimeline({ registrationStart, earlyBirdEnd, registrationEnd, eventDate, serverTime }: Props) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)

  const now = new Date(serverTime).getTime()
  // Hari pertandingan dimulai 00.00 WIB.
  const eventStart = eventDate.length === 10 ? `${eventDate}T00:00:00+07:00` : eventDate
  const points = [registrationStart, earlyBirdEnd, registrationEnd, eventStart].map((v) => new Date(v).getTime())

  // Tahap: 0 Early Bird, 1 harga normal, 2 menunggu pertandingan, 3 pertandingan sudah dimulai.
  const nextIdx = points.slice(1).findIndex((t) => now < t)
  const stage = nextIdx === -1 ? 3 : nextIdx
  const frac = stage < 3 ? Math.min(1, Math.max(0, (now - points[stage]) / (points[stage + 1] - points[stage]))) : 0
  // Tiap tahap diberi lebar sama (bukan sebanding durasi) supaya label tanggal tidak berdempetan.
  const progress = stage === 3 ? 100 : ((stage + frac) / 3) * 100
  const daysUntil = (t: number) => Math.max(0, Math.ceil((t - now) / DAY))

  const ebText = formatDeadline(lastMinuteOf(earlyBirdEnd), lang)
  const closeText = formatDeadline(lastMinuteOf(registrationEnd), lang)
  const summary = [
    <>
      {tr('Tahap Early Bird hingga', 'Early Bird until')} <b className="text-foreground">{ebText}</b>{' '}
      ({daysUntil(points[1])} {tr('hari lagi', 'days left')}). {tr('Pendaftaran ditutup', 'Registration closes')}{' '}
      {closeText} ({daysUntil(points[2])} {tr('hari lagi', 'days left')}).
    </>,
    <>
      {tr('Tahap harga normal. Pendaftaran ditutup', 'Normal price period. Registration closes')}{' '}
      <b className="text-foreground">{closeText}</b> ({daysUntil(points[2])} {tr('hari lagi', 'days left')}).
    </>,
    <>
      {tr('Pendaftaran sudah ditutup. Pertandingan', 'Registration is closed. The tournament is on')}{' '}
      <b className="text-foreground">{formatDate(eventDate, lang)}</b> ({daysUntil(points[3])} {tr('hari lagi', 'days left')}).
    </>,
    <>{tr('Pertandingan sudah berlangsung.', 'The tournament has taken place.')}</>,
  ][stage]

  const nodes = [
    { label: tr('Dibuka', 'Opens'), date: formatShortDeadline(registrationStart, lang) },
    { label: tr('Early Bird berakhir', 'Early Bird ends'), date: formatShortDeadline(lastMinuteOf(earlyBirdEnd), lang) },
    { label: tr('Pendaftaran ditutup', 'Registration closes'), date: formatShortDeadline(lastMinuteOf(registrationEnd), lang) },
    { label: tr('Hari pertandingan', 'Match day'), date: formatShortDeadline(eventStart, lang) },
  ]

  return (
    <div className="mt-6 rounded-lg border border-white/10 bg-background/75 p-4 backdrop-blur-sm sm:p-5">
      <p className="text-sm text-muted-foreground">{summary}</p>

      <div className="relative mt-8">
        {/* Garis dari tengah kolom pertama ke tengah kolom terakhir (grid 4 kolom → 12,5% di tiap sisi). */}
        <div className="absolute left-[12.5%] right-[12.5%] top-[7px] h-0.5 bg-white/15">
          <div className="h-full bg-crimson" style={{ width: `${progress}%` }} />
          {stage < 3 && (
            <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: `${progress}%` }}>
              <span className="absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wider text-crimson">
                {tr('Hari ini', 'Today')}
              </span>
              <span className="block size-3 rounded-full border-2 border-background bg-white ring-2 ring-crimson" />
            </div>
          )}
        </div>
        <ol className="relative grid grid-cols-4">
          {nodes.map((n, i) => {
            const reached = now >= points[i]
            const isNext = i === stage + 1
            return (
              <li key={n.label} className="flex flex-col items-center px-1 text-center">
                <span className={cn('size-4 rounded-full border-2', reached ? 'border-crimson bg-crimson' : 'border-white/30 bg-background')} />
                <span className="mt-2 text-[11px] leading-tight text-muted-foreground sm:text-xs">{n.label}</span>
                <span className={cn('mt-0.5 text-xs font-semibold tabular-nums sm:text-sm', isNext ? 'text-crimson' : 'text-foreground/80')}>
                  {n.date}
                </span>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
