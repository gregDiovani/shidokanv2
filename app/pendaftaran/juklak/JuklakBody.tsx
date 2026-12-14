'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CalendarDays, Download, FileText } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { api, API_BASE, EVENT_SLUG, errorMessage, type EventClass, type PublicEvent } from '@/lib/registration/api'
import { ageRangeLabel, formatDate, formatDeadline, genderLabel, pricingTypeLabel, rupiah, PRICING_TYPE } from '@/lib/registration/format'
import { Btn, Eyebrow, LoadingScreen, Notice } from '@/components/registration/ui'

const kelasLabel = (k: EventClass) =>
  k.name === 'Open' ? 'Open' : /^[-+]\d/.test(k.name) ? `${k.name} kg` : k.name

export default function JuklakBody() {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const [event, setEvent] = useState<PublicEvent | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<PublicEvent>(`/events/${EVENT_SLUG}`)
      .then(setEvent)
      .catch((err) => setError(errorMessage(err)))
  }, [])

  // Biaya per jumlah kategori: { count: { [pricingType]: price } }.
  const feeByCount = useMemo(() => {
    const map = new Map<number, Record<number, number>>()
    for (const p of event?.packages ?? []) {
      const row = map.get(p.category_count) ?? {}
      row[p.pricing_type] = p.price
      map.set(p.category_count, row)
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0])
  }, [event])

  if (error && !event) {
    return (
      <section className="mx-auto max-w-3xl px-4 pb-24 pt-40">
        <Notice tone="error" title={tr('Gagal memuat', 'Failed to load')}>{error}</Notice>
      </section>
    )
  }
  if (!event) return <div className="pt-32"><LoadingScreen label={tr('Memuat juklak…', 'Loading handbook…')} /></div>

  const handbookUrl = `${API_BASE}/events/${EVENT_SLUG}/handbook`

  return (
    <>
      {/* Hero */}
      <section className="relative isolate overflow-hidden border-b border-white/5">
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute -top-40 left-1/2 h-[28rem] w-[60rem] -translate-x-1/2 rounded-full bg-crimson/10 blur-3xl" />
        </div>
        <div className="mx-auto max-w-5xl px-4 pb-10 pt-32 sm:px-6 lg:px-8 lg:pt-36">
          <Link href="/pendaftaran" className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeft size={14} /> {tr('Kembali ke pendaftaran', 'Back to registration')}
          </Link>
          <Eyebrow>{event.name}</Eyebrow>
          <h1 className="font-display text-4xl font-bold uppercase leading-[1.05] sm:text-5xl">
            Technical Handbook
          </h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            {tr(
              'Ringkasan kategori, kelas, dan biaya. Peraturan lengkap ada di file Technical Handbook (PDF) resmi.',
              'Summary of categories, classes, and fees. Full rules are in the official Technical Handbook (PDF).',
            )}
          </p>

          <div className="mt-6">
            {event.handbook ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <a href={handbookUrl} target="_blank" rel="noopener noreferrer">
                  <Btn><Download size={16} /> {tr('Unduh Technical Handbook (PDF)', 'Download Technical Handbook (PDF)')}</Btn>
                </a>
                <span className="text-xs text-muted-foreground">
                  {tr('Diperbarui', 'Updated')} {formatDeadline(event.handbook.updated_at, lang)}
                </span>
              </div>
            ) : (
              <Notice><FileText size={16} className="shrink-0" /> {tr('File Technical Handbook (PDF) belum diunggah panitia.', 'The Technical Handbook (PDF) has not been uploaded yet.')}</Notice>
            )}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl space-y-12 px-4 pb-24 pt-10 sm:px-6 lg:px-8">
        {/* Tanggal penting */}
        <div>
          <h2 className="mb-4 flex items-center gap-2 font-display text-2xl font-bold uppercase">
            <CalendarDays size={22} className="text-crimson" /> {tr('Tanggal Penting', 'Key Dates')}
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <DateCard label={tr('Hari pertandingan', 'Competition day')} value={formatDate(event.event_date, lang)} />
            <DateCard label={tr('Pendaftaran ditutup', 'Registration closes')} value={formatDeadline(event.registration_end, lang)} />
            <DateCard label={tr('Early Bird berakhir', 'Early Bird ends')} value={formatDeadline(event.early_bird_end, lang)} />
          </div>
        </div>

        {/* Biaya */}
        <div>
          <h2 className="mb-4 font-display text-2xl font-bold uppercase">{tr('Biaya Pendaftaran', 'Registration Fees')}</h2>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left font-display text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="px-4 py-3">{tr('Jumlah kategori', 'Categories')}</th>
                  <th className="px-4 py-3 text-right">{pricingTypeLabel(PRICING_TYPE.EARLY_BIRD, lang)}</th>
                  <th className="px-4 py-3 text-right">{pricingTypeLabel(PRICING_TYPE.NORMAL, lang)}</th>
                </tr>
              </thead>
              <tbody>
                {feeByCount.map(([count, prices]) => (
                  <tr key={count} className="border-t">
                    <td className="px-4 py-3">{count} {tr('kategori', count > 1 ? 'categories' : 'category')}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-crimson">{prices[PRICING_TYPE.EARLY_BIRD] != null ? rupiah(prices[PRICING_TYPE.EARLY_BIRD]) : '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{prices[PRICING_TYPE.NORMAL] != null ? rupiah(prices[PRICING_TYPE.NORMAL]) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {tr('Biaya dihitung per kategori yang diikuti. Harga Early Bird termasuk kaos.', 'Fees are per category entered. Early Bird pricing includes a T-shirt.')}
          </p>
        </div>

        {/* Kategori & kelas */}
        <div>
          <h2 className="mb-4 font-display text-2xl font-bold uppercase">{tr('Kategori & Kelas', 'Categories & Classes')}</h2>
          <div className="space-y-6">
            {event.categories.map((c) => {
              const classes = [...c.classes].sort(
                (x, y) => x.gender - y.gender || x.min_age - y.min_age || (x.min_weight ?? -1) - (y.min_weight ?? -1) || x.code.localeCompare(y.code),
              )
              return (
                <div key={c.id} className="overflow-hidden rounded-lg border bg-card">
                  <div className="flex items-baseline justify-between gap-3 border-b bg-white/2 px-4 py-3">
                    <h3 className="font-display text-lg font-bold uppercase">{c.name}</h3>
                    <span className="text-xs text-muted-foreground">{c.classes.length} {tr('kelas', 'classes')}</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left font-display text-xs uppercase tracking-wider text-muted-foreground">
                          <th className="px-4 py-2.5">{tr('Kode', 'Code')}</th>
                          <th className="px-4 py-2.5">{tr('Kelompok usia', 'Age group')}</th>
                          <th className="px-4 py-2.5">{tr('Kelas', 'Class')}</th>
                          <th className="px-4 py-2.5">{tr('Gender', 'Gender')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {classes.map((k) => (
                          <tr key={k.id} className="border-t">
                            <td className="px-4 py-2.5 font-semibold">{k.code}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{ageRangeLabel(k.min_age, k.max_age, lang)}</td>
                            <td className="px-4 py-2.5">{kelasLabel(k)}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{genderLabel(k.gender, lang)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Rekening */}
        <div>
          <h2 className="mb-4 font-display text-2xl font-bold uppercase">{tr('Pembayaran', 'Payment')}</h2>
          <div className="whitespace-pre-line rounded-lg border bg-card p-6 text-sm leading-relaxed text-foreground">
            {event.payment_instructions}
          </div>
        </div>
      </section>
    </>
  )
}

function DateCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p className="mt-1.5 font-semibold text-foreground">{value}</p>
    </div>
  )
}
