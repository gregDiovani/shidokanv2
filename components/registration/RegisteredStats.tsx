'use client'

import { useEffect, useRef, useState } from 'react'
import { animate, useInView, useReducedMotion } from 'framer-motion'
import { Users } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { api, EVENT_SLUG, type EventStats } from '@/lib/registration/api'
import { formatDeadline } from '@/lib/registration/format'
import { cn } from '@/lib/utils'

type VisibleStats = Extract<EventStats, { visible: true }>

/** Warna sama dengan DisciplineBadge supaya disiplin terbaca konsisten di seluruh portal. */
const DISC_COLOR: { match: RegExp; bar: string; dot: string }[] = [
  { match: /kumite|full/i, bar: 'bg-crimson', dot: 'bg-crimson' },
  { match: /kata/i, bar: 'bg-[#f59e0b]', dot: 'bg-[#f59e0b]' },
  { match: /kick/i, bar: 'bg-[#38bdf8]', dot: 'bg-[#38bdf8]' },
]
const discColor = (code: string) => DISC_COLOR.find((d) => d.match.test(code)) ?? { bar: 'bg-white/40', dot: 'bg-white/40' }

/** Batas chip dojo yang ditampilkan; sisanya diringkas jadi "+N dojo lainnya". */
const MAX_DOJO_CHIPS = 12

/** Ambil ringkasan peserta. Gagal atau di bawah ambang → null, dan bagian ini tidak dirender sama sekali. */
function useEventStats(): VisibleStats | null {
  const [stats, setStats] = useState<VisibleStats | null>(null)
  useEffect(() => {
    let alive = true
    api<EventStats>(`/events/${EVENT_SLUG}/stats`)
      .then((s) => { if (alive && s.visible) setStats(s) })
      // Beranda tidak boleh rusak hanya karena API statistik bermasalah.
      .catch(() => undefined)
    return () => { alive = false }
  }, [])
  return stats
}

/** Angka berhitung naik saat pertama kali terlihat; langsung tampil bila pengguna memilih kurangi animasi. */
function CountUp({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true, margin: '-40px' })
  const reduce = useReducedMotion()
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!inView) return
    if (reduce) return setN(value)
    const controls = animate(0, value, { duration: 1.4, ease: 'easeOut', onUpdate: (v) => setN(Math.round(v)) })
    return () => controls.stop()
  }, [inView, reduce, value])
  return <span ref={ref} className={cn('tabular-nums', className)}>{n.toLocaleString('id-ID')}</span>
}

/** Versi lengkap untuk halaman pendaftaran: angka, sebaran disiplin, dan daftar dojo peserta. */
export default function RegisteredStats({ className }: { className?: string }) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const stats = useEventStats()
  if (!stats) return null

  const activeDisc = stats.disciplines.filter((d) => d.athletes > 0)
  // Satu atlet bisa ikut beberapa disiplin, jadi lebar bar dihitung dari total keikutsertaan, bukan jumlah atlet.
  const entries = activeDisc.reduce((sum, d) => sum + d.athletes, 0)
  const shownDojos = stats.dojos.slice(0, MAX_DOJO_CHIPS)
  const moreDojos = stats.dojos.length - shownDojos.length

  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-xl border border-white/10 bg-linear-to-br from-white/6 via-background/80 to-background/90 p-5 shadow-[0_24px_60px_-30px_rgba(0,0,0,0.9)] backdrop-blur-md sm:p-6',
        className,
      )}
    >
      <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-linear-to-r from-transparent via-crimson/70 to-transparent" />

      <p className="font-display text-xs font-semibold uppercase tracking-[0.2em] text-crimson">{tr('Peserta Terdaftar', 'Registered Participants')}</p>

      <div className="mt-4 grid grid-cols-3 gap-4">
        {[
          { value: stats.dojo_count, label: tr('Dojo', 'Dojos') },
          { value: stats.athlete_count, label: tr('Atlet', 'Athletes') },
          { value: activeDisc.length, label: tr('Disiplin', 'Disciplines') },
        ].map((s) => (
          <div key={s.label}>
            <CountUp value={s.value} className="block font-display text-4xl font-bold leading-none sm:text-5xl" />
            <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">{s.label}</p>
          </div>
        ))}
      </div>

      {entries > 0 && (
        <div className="mt-6">
          <div className="flex h-2 overflow-hidden rounded-full bg-white/10">
            {activeDisc.map((d) => (
              <div key={d.code} className={cn('h-full', discColor(d.code).bar)} style={{ width: `${(d.athletes / entries) * 100}%` }} />
            ))}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
            {activeDisc.map((d) => (
              <li key={d.code} className="inline-flex items-center gap-2 text-muted-foreground">
                <span className={cn('size-2 rounded-full', discColor(d.code).dot)} />
                {d.name} <span className="font-semibold tabular-nums text-foreground">{d.athletes}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 border-t border-white/10 pt-5">
        <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">{tr('Dojo peserta', 'Participating dojos')}</p>
        <ul className="flex flex-wrap gap-2">
          {shownDojos.map((d) => (
            <li key={d.name} className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/3 py-1 pl-3 pr-1 text-sm">
              <span className="font-semibold">{d.name}</span>
              {d.city && <span className="text-muted-foreground">· {d.city}</span>}
              <span className="rounded-full bg-crimson/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-crimson">{d.athletes}</span>
            </li>
          ))}
          {moreDojos > 0 && (
            <li className="inline-flex items-center rounded-full border border-dashed border-white/15 px-3 py-1 text-sm text-muted-foreground">
              +{moreDojos} {tr('dojo lainnya', 'more dojos')}
            </li>
          )}
        </ul>
      </div>

      <p className="mt-5 text-xs text-muted-foreground">
        {tr('Diperbarui', 'Updated')} {formatDeadline(stats.updated_at, lang)}
      </p>
    </div>
  )
}

/** Versi ringkas satu baris untuk highlight beranda. */
export function RegisteredStatsLine({ className }: { className?: string }) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const stats = useEventStats()
  if (!stats) return null
  return (
    <p className={cn('inline-flex items-center gap-2.5 rounded-full border border-crimson/30 bg-crimson/10 px-4 py-2 text-sm', className)}>
      <Users size={16} className="shrink-0 text-crimson" />
      <span>
        <CountUp value={stats.dojo_count} className="font-display text-base font-bold" /> {tr('dojo', 'dojos')}
        <span className="mx-1.5 text-muted-foreground">·</span>
        <CountUp value={stats.athlete_count} className="font-display text-base font-bold" /> {tr('atlet telah terdaftar', 'athletes registered')}
      </span>
    </p>
  )
}
