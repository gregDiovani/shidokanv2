'use client'

import { useMemo } from 'react'
import { useLanguage } from '@/lib/i18n'
import type { Period, PublicEvent } from '@/lib/registration/api'
import { pricingTypeLabel, rupiah, PRICING_TYPE } from '@/lib/registration/format'
import { Badge } from './ui'

/** Tabel biaya Early Bird vs Normal per jumlah disiplin. Ditampilkan di dashboard dojo (setelah login). */
export default function FeeTable({ packages, period }: { packages: PublicEvent['packages']; period: Period }) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)

  const byType = useMemo(() => {
    const map = new Map<number, PublicEvent['packages']>()
    for (const p of packages) map.set(p.pricing_type, [...(map.get(p.pricing_type) ?? []), p])
    return map
  }, [packages])

  return (
    <div>
      <h2 className="mb-2 font-display text-3xl font-bold uppercase">{tr('Biaya Pendaftaran', 'Registration Fees')}</h2>
      <p className="mb-6 text-sm text-muted-foreground">
        {tr(
          'Biaya per atlet, ditentukan dari jumlah disiplin yang diikuti (maksimal 3).',
          'Fee per athlete, based on the number of disciplines entered (max 3).',
        )}
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {[PRICING_TYPE.EARLY_BIRD, PRICING_TYPE.NORMAL].map((type) => {
          const rows = byType.get(type) ?? []
          const active = period.open && period.pricingType === type
          return (
            <div key={type} className={`rounded-lg border bg-card p-6 ${active ? 'border-crimson/50' : ''}`}>
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-xl font-bold uppercase">{pricingTypeLabel(type, lang)}</h3>
                {active && <Badge tone="crimson">{tr('Berlaku sekarang', 'Current')}</Badge>}
              </div>
              <ul className="space-y-2 text-sm">
                {rows.map((p) => (
                  <li key={p.id} className="flex justify-between gap-4 border-b pb-2 last:border-0">
                    <span className="text-muted-foreground">
                      {p.category_count} {tr('disiplin', p.category_count > 1 ? 'disciplines' : 'discipline')}
                    </span>
                    <span className="font-semibold tabular-nums">{rupiah(p.price)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-xs text-muted-foreground">
                {rows[0]?.includes_tshirt
                  ? tr('Termasuk kaos turnamen.', 'Includes tournament T-shirt.')
                  : tr('Tidak termasuk kaos.', 'T-shirt not included.')}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
