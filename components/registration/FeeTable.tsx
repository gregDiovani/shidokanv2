'use client'

import { useMemo } from 'react'
import { useLanguage } from '@/lib/i18n'
import type { Period, PublicEvent } from '@/lib/registration/api'
import { formatShortDeadline, lastMinuteOf, pricingTypeLabel, rupiah, PRICING_TYPE } from '@/lib/registration/format'
import { Badge } from './ui'

/** Kategori tunggal persis seperti tabel biaya di juklak. */
const SINGLE_CATEGORIES = ['Kumite Full Contact', 'Kata', 'Kickboxing (one match)']

/**
 * Tabel biaya mengikuti format juklak: tiap kategori tunggal, lalu 2 dan 3 kategori,
 * dengan kolom Early Bird (s.d. tanggal) dan Normal (setelah tanggal).
 */
export default function FeeTable({
  packages,
  period,
  earlyBirdEnd,
  title = true,
}: {
  packages: PublicEvent['packages']
  period: Period
  earlyBirdEnd: string
  title?: boolean
}) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)

  // { jumlah kategori: { [pricingType]: harga } }
  const priceOf = useMemo(() => {
    const map = new Map<number, Record<number, number>>()
    for (const p of packages) map.set(p.category_count, { ...map.get(p.category_count), [p.pricing_type]: p.price })
    return (count: number, type: number) => map.get(count)?.[type]
  }, [packages])

  // Batas eksklusif (1 Jan 00.00 WIB) → tampil sebagai hari terakhir yang masih Early Bird (31 Des).
  const ebDate = formatShortDeadline(lastMinuteOf(earlyBirdEnd), lang)
  const rows: { label: string; count: number }[] = [
    ...SINGLE_CATEGORIES.map((label) => ({ label, count: 1 })),
    { label: tr('2 kategori', '2 categories'), count: 2 },
    { label: tr('3 kategori', '3 categories'), count: 3 },
  ]
  const columns = [
    { type: PRICING_TYPE.EARLY_BIRD, note: tr(`s.d. ${ebDate}`, `until ${ebDate}`) },
    { type: PRICING_TYPE.NORMAL, note: tr(`setelah ${ebDate}`, `after ${ebDate}`) },
  ]
  // Kolom harga yang berlaku sekarang diberi latar tipis dari header sampai baris terakhir,
  // kolom lainnya diredupkan, supaya pelatih langsung melihat harga yang dipakai. Tutup = tidak ada sorotan.
  const isActive = (type: number) => period.open && period.pricingType === type
  // Netral (bukan merah) supaya sorotan halus; penanda utama tetap badge "Berlaku sekarang" di header.
  const activeCol = 'bg-white/5 shadow-[inset_1px_0_0_rgba(255,255,255,0.08),inset_-1px_0_0_rgba(255,255,255,0.08)]'
  const cell = (count: number, type: number) => {
    const v = priceOf(count, type)
    return v != null ? rupiah(v) : '—'
  }

  return (
    <div>
      {title && (
        <h2 className="mb-2 font-display text-3xl font-bold uppercase">{tr('Biaya Pendaftaran', 'Registration Fees')}</h2>
      )}
      <p className="mb-4 text-sm text-muted-foreground">
        {tr(
          'Biaya per atlet sesuai juklak, ditentukan dari jumlah kategori yang diikuti (maksimal 3).',
          'Fee per athlete as in the handbook, based on the number of categories entered (max 3).',
        )}
      </p>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left font-display text-xs uppercase tracking-wider text-muted-foreground">
              <th className="px-4 py-3">{tr('Kategori', 'Category')}</th>
              {columns.map((c) => {
                const active = isActive(c.type)
                return (
                  <th key={c.type} className={`px-4 py-3 text-right ${active ? `text-crimson ${activeCol}` : ''}`}>
                    <div className="flex flex-col items-end gap-1">
                      <span>{pricingTypeLabel(c.type, lang)} ({c.note})</span>
                      {active && <Badge tone="crimson">{tr('Berlaku sekarang', 'Current')}</Badge>}
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t">
                <td className="px-4 py-3">{r.label}</td>
                {columns.map((c) => (
                  <td
                    key={c.type}
                    className={`px-4 py-3 text-right font-semibold tabular-nums ${
                      isActive(c.type) ? `text-foreground ${activeCol}` : period.open ? 'text-muted-foreground' : ''
                    }`}
                  >
                    {cell(r.count, c.type)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {tr('Harga Early Bird termasuk tas lipat Shidokan; harga Normal tidak termasuk tas lipat.',
          'Early Bird pricing includes a Shidokan foldable bag; Normal pricing does not.')}
      </p>
    </div>
  )
}
