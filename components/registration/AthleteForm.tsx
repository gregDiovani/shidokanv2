'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLanguage } from '@/lib/i18n'
import {
  api, ApiError, errorMessage, newId,
  type Athlete, type PricingType, type PublicEvent, type Quote,
} from '@/lib/registration/api'
import {
  ageOn, classLabel, eligibilityReason, findPackage, isClassEligible, pricingTypeLabel, rupiah, suggestClass, TSHIRT_SIZES,
} from '@/lib/registration/format'
import { Info } from 'lucide-react'
import { TOURNAMENT } from '@/lib/registration/event-info'
import { Btn, Field, inputClass, Notice } from './ui'

interface CategoryState {
  enabled: boolean
  classId: string
  /** true bila pelatih memilih kelas sendiri: saran otomatis dari berat tidak menimpanya lagi. */
  manual: boolean
}

interface Props {
  event: PublicEvent
  athlete?: Athlete
  onSaved: () => void
  onCancel: () => void
  onStale: () => void
}

export default function AthleteForm({ event, athlete, onSaved, onCancel, onStale }: Props) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const isEdit = !!athlete

  // ID dibuat sekali per form: retry setelah jaringan putus tidak membuat atlet ganda.
  const [createId] = useState(() => newId())
  const [fullName, setFullName] = useState(athlete?.full_name ?? '')
  const [birthDate, setBirthDate] = useState(athlete?.birth_date ?? '')
  const [gender, setGender] = useState<0 | 1 | 2>(athlete?.gender ?? 0)
  const [weight, setWeight] = useState(athlete ? String(athlete.weight) : '')
  const [kta, setKta] = useState(athlete?.kta_number ?? '')
  const [tshirt, setTshirt] = useState(athlete?.tshirt_size ?? '')
  const [cats, setCats] = useState<Record<string, CategoryState>>(() => {
    const init: Record<string, CategoryState> = {}
    for (const c of event.categories) {
      const existing = athlete?.categories.find((x) => x.event_category_id === c.id)
      init[c.id] = { enabled: !!existing, classId: existing?.event_class_id ?? '', manual: !!existing }
    }
    return init
  })

  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [pendingQuote, setPendingQuote] = useState<Quote | null>(null)

  const age = useMemo(() => ageOn(birthDate, event.age_reference_date), [birthDate, event.age_reference_date])
  const weightNum = weight.trim() === '' ? null : Number(weight)

  const eligibleByCategory = useMemo(() => {
    const map: Record<string, PublicEvent['categories'][number]['classes']> = {}
    for (const c of event.categories) {
      map[c.id] = age === null || gender === 0 ? [] : c.classes.filter((k) => isClassEligible(k, age, gender))
    }
    return map
  }, [event.categories, age, gender])

  // Usia/gender/berat berubah: kelas yang tidak lagi layak dikosongkan, saran berat diperbarui.
  useEffect(() => {
    setCats((prev) => {
      let changed = false
      const next = { ...prev }
      for (const c of event.categories) {
        const s = prev[c.id]
        if (!s?.enabled) continue
        const eligible = eligibleByCategory[c.id]
        // Disiplin tidak lagi punya kelas untuk usia/gender ini: lepaskan agar tidak menahan simpan.
        if (eligible.length === 0) {
          next[c.id] = { enabled: false, classId: '', manual: false }
          changed = true
          continue
        }
        const stillValid = eligible.some((k) => k.id === s.classId)
        if (s.manual && stillValid) continue
        const suggestion = suggestClass(eligible, weightNum)?.id ?? ''
        const classId = stillValid && !suggestion ? s.classId : suggestion
        if (classId !== s.classId || (!stillValid && s.manual)) {
          next[c.id] = { ...s, classId, manual: false }
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [eligibleByCategory, weightNum, event.categories])

  const selected = event.categories.filter((c) => cats[c.id]?.enabled)
  const count = selected.length

  // Estimasi tampilan saja; harga final selalu dari server (create memakai confirmed_fee, edit memakai /quote).
  const estimatedType: PricingType | null = useMemo(() => {
    if (!event.period.open) return null
    if (!athlete) return event.period.pricingType
    const oldIds = new Set(athlete.categories.map((c) => c.event_category_id))
    const added = selected.some((c) => !oldIds.has(c.id))
    return added ? event.period.pricingType : athlete.package.pricing_type
  }, [athlete, event.period, selected])
  const estimate = estimatedType && count > 0 ? findPackage(event.packages, estimatedType, count) : undefined
  const showTshirt = !!estimate?.includes_tshirt

  function payloadFields() {
    return {
      full_name: fullName.trim().replace(/\s+/g, ' '),
      birth_date: birthDate,
      gender: gender as 1 | 2,
      weight: weightNum as number,
      kta_number: kta.trim() || null,
      tshirt_size: showTshirt ? tshirt || null : null,
      categories: selected.map((c) => ({ event_category_id: c.id, event_class_id: cats[c.id].classId })),
    }
  }

  function validate(): string | null {
    if (!fullName.trim()) return tr('Nama lengkap wajib diisi.', 'Full name is required.')
    if (age === null) return tr('Tanggal lahir wajib diisi.', 'Date of birth is required.')
    if (gender === 0) return tr('Pilih jenis kelamin.', 'Select gender.')
    if (weightNum === null || !(weightNum > 0) || weightNum > 999.99) return tr('Berat badan tidak valid.', 'Invalid weight.')
    if (count < 1 || count > 3) return tr('Pilih 1 sampai 3 disiplin.', 'Select 1 to 3 disciplines.')
    for (const c of selected) {
      if (!cats[c.id].classId) return tr(`Pilih kelas untuk ${c.name}.`, `Select a class for ${c.name}.`)
    }
    if (showTshirt && !tshirt) return tr('Pilih ukuran kaos.', 'Select T-shirt size.')
    return null
  }

  function handleError(err: unknown) {
    if (err instanceof ApiError && err.code === 'STALE_VERSION') {
      setError(tr('Data atlet ini sudah diubah di perangkat lain. Muat ulang data lalu coba lagi.',
        'This athlete was changed elsewhere. Reload and try again.'))
      onStale()
      return
    }
    if (err instanceof ApiError && (err.code === 'QUOTE_CHANGED' || err.code === 'QUOTE_REQUIRED') && err.details?.quote) {
      setPendingQuote(err.details.quote as Quote)
      return
    }
    setError(errorMessage(err))
  }

  async function submit(confirmedFee?: number) {
    setError('')
    const v = validate()
    if (v) return setError(v)
    setSaving(true)
    try {
      if (!isEdit) {
        await api('/dojo/athletes', {
          method: 'POST',
          json: { id: createId, ...payloadFields(), confirmed_fee: confirmedFee ?? estimate?.price },
        })
        return onSaved()
      }
      // Edit: cek dulu ke server apakah paket/biaya berubah, supaya pelatih melihat selisihnya sebelum menyimpan.
      if (confirmedFee === undefined) {
        const { quote } = await api<{ quote: Quote & { package_changed: boolean } }>(`/dojo/athletes/${athlete!.id}/quote`, {
          method: 'POST',
          json: { version: athlete!.version, ...payloadFields() },
        })
        if (quote.package_changed) {
          setPendingQuote(quote)
          return
        }
      }
      await api(`/dojo/athletes/${athlete!.id}`, {
        method: 'PATCH',
        json: {
          version: athlete!.version, ...payloadFields(),
          ...(confirmedFee !== undefined ? { confirmed_fee: confirmedFee } : {}),
        },
      })
      onSaved()
    } catch (err) {
      handleError(err)
    } finally {
      setSaving(false)
    }
  }

  if (pendingQuote) {
    return (
      <div className="space-y-6">
        <Notice tone="warning" title={tr('Konfirmasi perubahan biaya', 'Confirm fee change')}>
          <p className="text-base">
            {pendingQuote.previous_fee !== null && (
              <>
                <span className="line-through opacity-70">{rupiah(pendingQuote.previous_fee)}</span>{' → '}
              </>
            )}
            <strong className="text-foreground">{rupiah(pendingQuote.new_fee)}</strong>{' '}
            <span className="text-sm">({pricingTypeLabel(pendingQuote.pricing_type, lang)})</span>
          </p>
          {pendingQuote.difference !== null && pendingQuote.difference !== 0 && (
            <p className="mt-3 rounded-md border bg-background/60 px-3 py-2">
              {pendingQuote.difference > 0 ? (
                <>
                  {tr('Selisih:', 'Difference:')} <strong className="text-foreground">+{rupiah(pendingQuote.difference)}</strong>.{' '}
                  {tr(
                    'Bila biaya lama sudah ditransfer, cukup transfer selisih ini.',
                    'If the previous fee was already paid, transfer only this difference.',
                  )}
                </>
              ) : (
                <>
                  {tr('Biaya turun', 'Fee decreases by')} <strong className="text-foreground">{rupiah(-pendingQuote.difference)}</strong>.{' '}
                  {tr(
                    'Biaya yang sudah ditransfer tidak dapat dikembalikan.',
                    'Fees already transferred are non-refundable.',
                  )}
                </>
              )}
            </p>
          )}
          {pendingQuote.normal_reprice_warning && (
            <p className="mt-2">
              {tr(
                'Ada disiplin baru setelah Early Bird berakhir, jadi harga berubah ke Normal. ',
                'A discipline was added after Early Bird ended, so the fee changes to Regular. ',
              )}
              <strong className="text-foreground">
                {tr('Harga tidak bisa kembali ke Early Bird.', 'It cannot go back to Early Bird.')}
              </strong>
            </p>
          )}
        </Notice>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Btn variant="ghost" onClick={() => setPendingQuote(null)} disabled={saving}>{tr('Kembali', 'Back')}</Btn>
          <Btn onClick={() => submit(pendingQuote.new_fee)} loading={saving}>
            {tr('Setuju & simpan', 'Accept & save')}
          </Btn>
        </div>
      </div>
    )
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      className="space-y-6"
    >
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field label={tr('Nama lengkap', 'Full name')} htmlFor="full_name" required className="sm:col-span-2">
          <input
            id="full_name"
            maxLength={150}
            value={fullName}
            onChange={(e) => setFullName(e.target.value.toLocaleUpperCase('id-ID'))}
            autoCapitalize="characters"
            autoComplete="off"
            className={inputClass}
          />
        </Field>
        <Field
          label={tr('Tanggal lahir', 'Date of birth')}
          htmlFor="birth_date"
          required
          hint={age !== null ? tr(`Usia ${age} tahun per tanggal acuan`, `Age ${age} on reference date`) : undefined}
        >
          <input id="birth_date" type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className={inputClass} />
        </Field>
        <Field label={tr('Jenis kelamin', 'Gender')} required>
          <div className="grid grid-cols-2 gap-2">
            {([1, 2] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGender(g)}
                className={`rounded-md border px-4 py-2.5 font-display text-sm uppercase tracking-wider transition-colors ${
                  gender === g ? 'border-crimson bg-crimson/10 text-crimson' : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                {g === 1 ? tr('Putra', 'Male') : tr('Putri', 'Female')}
              </button>
            ))}
          </div>
        </Field>
        <Field
          label={tr('Berat badan (kg)', 'Weight (kg)')}
          htmlFor="weight"
          required
          hint={tr(
            `Isi perkiraan berat saat timbang resmi (${TOURNAMENT.weighIn.id}). .`,
            `Enter the expected weight at the official weigh-in (${TOURNAMENT.weighIn.en}).`,
          )}
        >
          <input
            id="weight" type="number" inputMode="decimal" step="0.1" min="1" max="999.99"
            value={weight} onChange={(e) => setWeight(e.target.value)} className={inputClass}
          />
        </Field>
        <Field label={tr('No. KTA', 'Member ID (KTA)')} htmlFor="kta" hint={tr('Opsional', 'Optional')}>
          <input id="kta" maxLength={50} value={kta} onChange={(e) => setKta(e.target.value)} className={inputClass} />
        </Field>
      </div>

      {/* Disiplin */}
      <div>
        <p className="mb-1 font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">
          {tr('Disiplin & kelas', 'Disciplines & classes')} <span className="text-crimson">*</span>
        </p>
        <p className="mb-3 text-xs text-muted-foreground">
          {age === null || gender === 0
            ? tr('Isi tanggal lahir dan jenis kelamin dulu untuk melihat kelas yang sesuai.', 'Fill in date of birth and gender first to see eligible classes.')
            : tr('Pilih 1–3 disiplin. Kelas berat disarankan dari berat badan; boleh diganti.', 'Pick 1–3 disciplines. Weight class is suggested from weight; you may change it.')}
        </p>
        <div className="space-y-3">
          {event.categories.map((c) => {
            const s = cats[c.id]
            const eligible = eligibleByCategory[c.id]
            const noClass = age !== null && gender !== 0 && eligible.length === 0
            const disabled = age === null || gender === 0 || eligible.length === 0
            const reason = noClass ? eligibilityReason(c.classes, age, gender, lang) : null
            // Semua kelas untuk gender atlet, diurut dari umur termuda lalu berat teringan.
            // Yang tidak sesuai umur tetap tampil tapi abu-abu (tidak bisa dipilih).
            const allClasses = gender === 0 ? [] : c.classes
              .filter((k) => k.gender === 0 || k.gender === gender)
              .slice()
              .sort((x, y) => x.min_age - y.min_age || (x.min_weight ?? -1) - (y.min_weight ?? -1) || x.code.localeCompare(y.code))
            const showSelect = (s.enabled || noClass) && age !== null && gender !== 0 && allClasses.length > 0
            return (
              <div key={c.id} className={`rounded-md border p-4 ${s.enabled ? 'border-crimson/40 bg-crimson/5' : noClass ? 'border-white/5 bg-muted/20' : 'bg-muted/40'}`}>
                <label className={`flex items-center gap-3 ${disabled ? '' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={s.enabled}
                    onChange={(e) =>
                      setCats((prev) => ({
                        ...prev,
                        [c.id]: {
                          enabled: e.target.checked,
                          classId: e.target.checked ? suggestClass(eligible, weightNum)?.id ?? '' : '',
                          manual: false,
                        },
                      }))
                    }
                    className="size-4 accent-crimson disabled:opacity-40"
                  />
                  <span className={`font-display font-semibold uppercase tracking-wide ${disabled ? 'text-muted-foreground' : ''}`}>{c.name}</span>
                  {/* Disiplin tetap tampil walau belum/ tidak layak, dengan status alasan agar tidak membingungkan. */}
                  {reason && (
                    <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
                      <Info size={12} /> {reason}
                    </span>
                  )}
                </label>
                {showSelect && (
                  <select
                    aria-label={tr(`Kelas ${c.name}`, `${c.name} class`)}
                    value={s.classId}
                    disabled={!s.enabled}
                    onChange={(e) => setCats((prev) => ({ ...prev, [c.id]: { ...prev[c.id], classId: e.target.value, manual: true } }))}
                    className={`${inputClass} mt-3 ${!s.enabled ? 'opacity-60' : ''}`}
                  >
                    <option value="">{tr('— Pilih kelas —', '— Select class —')}</option>
                    {allClasses.map((k) => {
                      const ok = isClassEligible(k, age!, gender)
                      return (
                        <option key={k.id} value={k.id} disabled={!ok}>
                          {classLabel(k, lang)}{ok ? '' : tr('  (tidak sesuai umur)', '  (age not eligible)')}
                        </option>
                      )
                    })}
                  </select>
                )}
                {(() => {
                  // Peringatan bila berat yang diisi di luar rentang kelas terpilih (Kata tidak punya batas berat).
                  const k = s.enabled ? c.classes.find((x) => x.id === s.classId) : undefined
                  if (!k || weightNum === null || !(weightNum > 0)) return null
                  if (k.min_weight === null && k.max_weight === null) return null
                  const tooLight = k.min_weight !== null && weightNum <= k.min_weight
                  const tooHeavy = k.max_weight !== null && weightNum > k.max_weight
                  if (!tooLight && !tooHeavy) return null
                  const suggested = suggestClass(eligibleByCategory[c.id], weightNum)
                  return (
                    <p className="mt-2 flex items-start gap-1.5 text-xs text-[#fbbf24]">
                      <Info size={13} className="mt-0.5 shrink-0" />
                      <span>
                        {tooHeavy
                          ? tr(`Berat ${weightNum} kg melebihi kelas ini (${k.name} kg).`, `${weightNum} kg is above this class (${k.name} kg).`)
                          : tr(`Berat ${weightNum} kg lebih ringan dari kelas ini (${k.name} kg) — boleh naik kelas.`, `${weightNum} kg is below this class (${k.name} kg) — moving up is allowed.`)}
                        {suggested && suggested.id !== k.id && (
                          <> {tr('Kelas sesuai berat:', 'Matching class:')} <strong>{suggested.code} ({suggested.name}{suggested.name === 'Open' ? '' : ' kg'})</strong>.</>
                        )}
                        {' '}{tr('Kelas final mengikuti hasil timbang resmi.', 'Final class follows the official weigh-in.')}
                      </span>
                    </p>
                  )
                })()}
              </div>
            )
          })}
        </div>
      </div>

      {showTshirt && (
        <Field label={tr('Ukuran kaos', 'T-shirt size')} htmlFor="tshirt" required>
          <select id="tshirt" value={tshirt} onChange={(e) => setTshirt(e.target.value)} className={inputClass}>
            <option value="">{tr('— Pilih ukuran —', '— Select size —')}</option>
            {TSHIRT_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
      )}

      {/* Estimasi biaya */}
      <div className="flex items-center justify-between rounded-md border bg-background px-5 py-4">
        <div>
          <p className="font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">
            {tr('Estimasi biaya', 'Estimated fee')}
          </p>
          <p className="text-xs text-muted-foreground">
            {estimate
              ? `${pricingTypeLabel(estimate.pricing_type, lang)} · ${count} ${tr('disiplin', count > 1 ? 'disciplines' : 'discipline')}`
              : tr('Pilih disiplin dulu', 'Select disciplines first')}
          </p>
        </div>
        <p className="font-display text-2xl font-bold">{estimate ? rupiah(estimate.price) : '—'}</p>
      </div>
      {/* Peringatan pindah ke harga Normal sengaja hanya muncul saat Simpan (layar konfirmasi), tidak saat mencentang. */}

      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Btn type="button" variant="ghost" onClick={onCancel} disabled={saving}>{tr('Batal', 'Cancel')}</Btn>
        <Btn type="submit" loading={saving}>{isEdit ? tr('Simpan perubahan', 'Save changes') : tr('Daftarkan atlet', 'Register athlete')}</Btn>
      </div>
    </form>
  )
}
