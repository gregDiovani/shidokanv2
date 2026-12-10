'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { LogOut, Pencil, Plus, Trash2 } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import {
  api, ApiError, errorMessage, EVENT_SLUG, setCsrfToken,
  type Athlete, type Declarations, type PublicEvent, type Roster, type SessionInfo,
} from '@/lib/registration/api'
import { ageOn, formatDate, formatDeadline, genderLabel, periodLabel, pricingTypeLabel, rupiah } from '@/lib/registration/format'
import { Badge, Btn, Eyebrow, LoadingScreen, Modal, Notice, Stat } from '@/components/registration/ui'
import AthleteForm from '@/components/registration/AthleteForm'
import ReceiptPanel from '@/components/registration/ReceiptPanel'

const NO_DECL: Declarations = { documents: false, handbook: false, data_accuracy: false }

export default function DojoDashboardBody() {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const router = useRouter()

  const [roster, setRoster] = useState<Roster | null>(null)
  const [event, setEvent] = useState<PublicEvent | null>(null)
  const [loadError, setLoadError] = useState('')
  const [decl, setDecl] = useState<Declarations>(NO_DECL)
  const [editing, setEditing] = useState<Athlete | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Athlete | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState('')

  const loadRoster = useCallback(async () => {
    try {
      const r = await api<Roster>('/dojo/dashboard')
      setRoster(r)
      setLoadError('')
      return r
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        router.replace('/pendaftaran')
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
        if (s.role !== 'DOJO') return router.replace('/pendaftaran')
        setCsrfToken(s.csrf_token)
      } catch {
        return router.replace('/pendaftaran')
      }
      const r = await loadRoster()
      try {
        setEvent(await api<PublicEvent>(`/events/${r?.event.slug ?? EVENT_SLUG}`))
      } catch (err) {
        setLoadError(errorMessage(err))
      }
    })()
  }, [loadRoster, router])

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {
      // Sesi mungkin sudah kedaluwarsa; tetap arahkan keluar.
    }
    setCsrfToken(null)
    router.replace('/pendaftaran')
  }

  async function confirmDelete() {
    if (!deleting) return
    setBusy(true)
    setDeleteError('')
    try {
      await api(`/dojo/athletes/${deleting.id}`, { method: 'DELETE', json: { version: deleting.version, declarations: decl } })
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
  const declOk = decl.documents && decl.handbook && decl.data_accuracy
  const canEdit = isOpen && declOk
  const period = periodLabel(roster.event.period, lang)

  const declItems: { key: keyof Declarations; id: string; en: string }[] = [
    { key: 'documents', id: 'Dokumen persyaratan setiap atlet sudah lengkap dan siap ditunjukkan saat registrasi ulang.', en: 'Each athlete’s required documents are complete and ready for re-registration.' },
    { key: 'handbook', id: 'Saya sudah membaca dan menyetujui peraturan/technical handbook turnamen.', en: 'I have read and agree to the tournament rules / technical handbook.' },
    { key: 'data_accuracy', id: 'Data yang saya isi benar. Kesalahan data menjadi tanggung jawab dojo.', en: 'The data I entered is accurate. Data errors are the dojo’s responsibility.' },
  ]

  return (
    <>
      <section className="mx-auto max-w-7xl px-4 pb-10 pt-36 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Eyebrow>{roster.event.name}</Eyebrow>
            <h1 className="font-display text-4xl font-bold uppercase leading-[1.05] sm:text-5xl">{roster.dojo.name}</h1>
            <p className="mt-2 text-muted-foreground">
              {roster.dojo.city} · {tr('Pelatih', 'Coach')}: {roster.dojo.coach_name}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={period.tone === 'open' ? 'crimson' : 'muted'}>{period.text}</Badge>
            <Btn variant="ghost" size="sm" onClick={logout}><LogOut size={14} /> {tr('Keluar', 'Sign out')}</Btn>
          </div>
        </div>
        {isOpen && (
          <p className="mt-4 text-sm text-muted-foreground">
            {tr('Pendaftaran ditutup', 'Registration closes')} {formatDeadline(roster.event.registration_end, lang)}
          </p>
        )}
      </section>

      <section className="mx-auto max-w-7xl space-y-10 px-4 pb-24 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Stat label={tr('Atlet', 'Athletes')} value={roster.totals.athletes} />
          <Stat label={tr('Total disiplin', 'Total disciplines')} value={roster.totals.disciplines} />
          <Stat label={tr('Total biaya', 'Total fee')} value={rupiah(roster.totals.registration_fee)} />
        </div>

        {flash && <Notice tone="success">{flash}</Notice>}
        {loadError && <Notice tone="error">{loadError}</Notice>}

        {!isOpen && (
          <Notice tone="warning" title={period.text}>
            {tr('Data hanya bisa dilihat. Hubungi panitia bila ada perubahan.', 'Data is read-only. Contact the organisers for changes.')}
          </Notice>
        )}

        {isOpen && (
          <div className="rounded-lg border bg-card p-6">
            <h2 className="mb-1 text-xl font-bold uppercase">{tr('Pernyataan Pelatih', 'Coach Declarations')}</h2>
            <p className="mb-4 text-sm text-muted-foreground">
              {tr('Centang ketiganya sebelum menambah, mengubah, atau menghapus atlet.', 'Tick all three before adding, editing, or removing athletes.')}
            </p>
            <div className="space-y-3">
              {declItems.map((d) => (
                <label key={d.key} className="flex cursor-pointer items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={decl[d.key]}
                    onChange={(e) => setDecl((p) => ({ ...p, [d.key]: e.target.checked }))}
                    className="mt-0.5 size-4 shrink-0 accent-crimson"
                  />
                  <span className={decl[d.key] ? 'text-foreground' : 'text-muted-foreground'}>{lang === 'id' ? d.id : d.en}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-3">
          {/* Daftar atlet */}
          <div className="lg:col-span-2">
            <div className="mb-4 flex items-center justify-between gap-4">
              <h2 className="font-display text-3xl font-bold uppercase">{tr('Daftar Atlet', 'Athletes')}</h2>
              {isOpen && (
                <Btn onClick={() => { setFlash(''); setEditing('new') }} disabled={!canEdit} title={!declOk ? tr('Centang pernyataan dulu', 'Tick the declarations first') : undefined}>
                  <Plus size={16} /> {tr('Tambah atlet', 'Add athlete')}
                </Btn>
              )}
            </div>

            {roster.athletes.length === 0 ? (
              <div className="rounded-lg border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
                {tr('Belum ada atlet terdaftar.', 'No athletes registered yet.')}
              </div>
            ) : (
              <div className="space-y-3">
                {roster.athletes.map((a) => {
                  const age = ageOn(a.birth_date, roster.event.age_reference_date)
                  return (
                    <article key={a.id} className="rounded-lg border bg-card p-5 transition hover:border-crimson/50">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <h3 className="truncate text-xl font-bold uppercase">{a.full_name}</h3>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {genderLabel(a.gender, lang)} · {age} {tr('th', 'yrs')} ({formatDate(a.birth_date, lang)}) · {a.weight} kg
                            {a.kta_number && <> · KTA {a.kta_number}</>}
                            {a.tshirt_size && <> · {tr('Kaos', 'Shirt')} {a.tshirt_size}</>}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {a.categories.map((c) => (
                              <Badge key={c.id} tone="crimson">{c.category_name} · {c.class_code} {c.class_name}</Badge>
                            ))}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-4 sm:flex-col sm:items-end">
                          <div className="sm:text-right">
                            <p className="font-display text-lg font-bold">{rupiah(a.package.fee)}</p>
                            <p className="text-xs text-muted-foreground">{pricingTypeLabel(a.package.pricing_type, lang)}</p>
                          </div>
                          {isOpen && (
                            <div className="flex gap-2">
                              <Btn size="sm" variant="ghost" disabled={!canEdit} onClick={() => { setFlash(''); setEditing(a) }} aria-label={tr('Ubah', 'Edit')}>
                                <Pencil size={14} />
                              </Btn>
                              <Btn size="sm" variant="danger" disabled={!canEdit} onClick={() => { setDeleteError(''); setDeleting(a) }} aria-label={tr('Hapus', 'Delete')}>
                                <Trash2 size={14} />
                              </Btn>
                            </div>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}

            {roster.totals.by_tier.length > 0 && (
              <div className="mt-6 rounded-lg border bg-card p-5 text-sm">
                <p className="mb-3 font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">{tr('Rincian biaya', 'Fee breakdown')}</p>
                <ul className="space-y-1.5">
                  {roster.totals.by_tier.map((t) => (
                    <li key={`${t.pricing_type}-${t.category_count}`} className="flex justify-between gap-4">
                      <span className="text-muted-foreground">
                        {pricingTypeLabel(t.pricing_type, lang)} · {t.category_count} {tr('disiplin', 'disc.')} × {t.athletes} {tr('atlet', 'athl.')}
                      </span>
                      <span>{rupiah(t.price * t.athletes)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Pembayaran */}
          <div>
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
            declarations={decl}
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

      <Modal open={deleting !== null} onClose={() => setDeleting(null)} title={tr('Hapus Atlet', 'Remove Athlete')}>
        <p className="mb-6 text-sm text-muted-foreground">
          {tr('Hapus', 'Remove')} <strong className="text-foreground">{deleting?.full_name}</strong>{' '}
          {tr('dari pendaftaran? Tindakan ini tidak bisa dibatalkan.', 'from the registration? This cannot be undone.')}
        </p>
        {deleteError && <Notice tone="error" className="mb-4">{deleteError}</Notice>}
        <div className="flex justify-end gap-3">
          <Btn variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>{tr('Batal', 'Cancel')}</Btn>
          <Btn variant="primary" onClick={confirmDelete} loading={busy}>{tr('Hapus', 'Remove')}</Btn>
        </div>
      </Modal>
    </>
  )
}
