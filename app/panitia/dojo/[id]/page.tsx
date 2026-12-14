'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Download, FileText, KeyRound, Pencil, Power } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { api, API_BASE, errorMessage, type Roster } from '@/lib/registration/api'
import { ageOn, formatDate, formatDeadline, formatSize, genderLabel, pricingTypeLabel, rupiah } from '@/lib/registration/format'
import { Badge, Btn, DisciplineBadge, Eyebrow, LoadingScreen, Modal, Notice, Stat } from '@/components/registration/ui'
import PanitiaShell, { useAdminRole } from '@/components/registration/PanitiaShell'
import AccessCodeNotice from '@/components/registration/AccessCodeNotice'
import ContactForm from '@/components/registration/ContactForm'

export default function PanitiaDojoPage() {
  return (
    <PanitiaShell>
      <DojoDetail />
    </PanitiaShell>
  )
}

function DojoDetail() {
  const { id } = useParams<{ id: string }>()
  const { lang } = useLanguage()
  const tr = (a: string, b: string) => (lang === 'id' ? a : b)
  const role = useAdminRole()

  const [roster, setRoster] = useState<Roster | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [newCode, setNewCode] = useState<string | null>(null)
  const [editingContact, setEditingContact] = useState(false)

  const load = useCallback(async () => {
    try {
      setRoster(await api<Roster>(`/admin/dojo-registrations/${id}`))
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  async function resetCode() {
    if (!window.confirm(tr(
      'Buat kode akses baru? Kode lama langsung tidak berlaku dan pelatih yang sedang login akan keluar.',
      'Generate a new access code? The old code stops working and logged-in coaches are signed out.',
    ))) return
    setBusy(true)
    try {
      const res = await api<{ access_code: string }>(`/admin/dojo-registrations/${id}/reset-code`, { method: 'POST' })
      setNewCode(res.access_code)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function toggleAccess() {
    if (!roster) return
    const next = !roster.registration.access_enabled
    if (!next && !window.confirm(tr('Nonaktifkan akses dojo ini? Pelatih tidak bisa login.', 'Disable access for this dojo? The coach will not be able to sign in.'))) return
    setBusy(true)
    try {
      await api(`/admin/dojo-registrations/${id}/access`, { method: 'PATCH', json: { access_enabled: next } })
      await load()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (!roster) {
    return error ? <Notice tone="error" title={tr('Gagal memuat', 'Failed to load')}>{error}</Notice> : <LoadingScreen label={tr('Memuat…', 'Loading…')} />
  }

  return (
    <div className="space-y-8">
      <Link href="/panitia" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={14} /> {tr('Kembali ke rekap', 'Back to summary')}
      </Link>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Eyebrow>{roster.dojo.dojo_code}</Eyebrow>
          <h1 className="font-display text-4xl font-bold uppercase leading-[1.05]">{roster.dojo.name}</h1>
          <p className="mt-2 text-muted-foreground">
            {[roster.dojo.coach_name, roster.dojo.city, roster.dojo.phone, roster.dojo.email].filter((v) => v && v !== '-').join(' · ') || tr('Kontak belum diisi', 'Contact not filled')}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {roster.registration.access_enabled ? <Badge tone="crimson">{tr('Akses aktif', 'Access enabled')}</Badge> : <Badge>{tr('Akses nonaktif', 'Access disabled')}</Badge>}
            <Badge>
              {roster.registration.declarations_accepted_at
                ? `${tr('Pernyataan disetujui', 'Declarations accepted')} ${formatDeadline(roster.registration.declarations_accepted_at, lang)}`
                : tr('Belum ada pernyataan', 'No declarations yet')}
            </Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {/* Excel berisi dojo ini saja (daftar peserta/timbang, atlet, kelas). */}
          <a
            href={`${API_BASE}/admin/events/${roster.event.id}/report.xlsx?dojo_registration_id=${roster.registration.id}`}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-crimson px-5 py-3 font-display text-sm font-semibold uppercase tracking-wider text-white transition-colors hover:bg-crimson-dark"
          >
            <Download size={16} /> {tr('Unduh Excel', 'Download Excel')}
          </a>
          <Btn variant="ghost" onClick={() => setEditingContact(true)}><Pencil size={16} /> {tr('Ubah kontak', 'Edit contact')}</Btn>
          {role >= 2 && (
            <>
              <Btn variant="outline" onClick={resetCode} loading={busy}><KeyRound size={16} /> {tr('Reset kode', 'Reset code')}</Btn>
              <Btn variant="ghost" onClick={toggleAccess} disabled={busy}>
                <Power size={16} /> {roster.registration.access_enabled ? tr('Nonaktifkan', 'Disable') : tr('Aktifkan', 'Enable')}
              </Btn>
            </>
          )}
        </div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label={tr('Atlet', 'Athletes')} value={roster.totals.athletes} />
        <Stat label={tr('Disiplin', 'Disciplines')} value={roster.totals.disciplines} />
        <Stat label={tr('Total biaya', 'Total fee')} value={rupiah(roster.totals.registration_fee)} />
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <h2 className="mb-4 font-display text-2xl font-bold uppercase">{tr('Atlet', 'Athletes')}</h2>
          {roster.athletes.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">{tr('Belum ada atlet.', 'No athletes.')}</div>
          ) : (
            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left font-display text-xs uppercase tracking-wider text-muted-foreground">
                    <th className="px-4 py-3">{tr('Nama', 'Name')}</th>
                    <th className="px-4 py-3">{tr('Data', 'Info')}</th>
                    <th className="px-4 py-3">{tr('Kelas', 'Classes')}</th>
                    <th className="px-4 py-3 text-right">{tr('Biaya', 'Fee')}</th>
                  </tr>
                </thead>
                <tbody>
                  {roster.athletes.map((a) => (
                    <tr key={a.id} className="border-t align-top">
                      <td className="px-4 py-3">
                        <p className="font-semibold">{a.full_name}</p>
                        {a.kta_number && <p className="text-xs text-muted-foreground">KTA {a.kta_number}</p>}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {genderLabel(a.gender, lang)} · {ageOn(a.birth_date, roster.event.age_reference_date)} {tr('th', 'yrs')}<br />
                        <span className="text-xs">{formatDate(a.birth_date, lang)} · {a.weight} kg{a.tshirt_size && ` · ${tr('Kaos', 'Shirt')} ${a.tshirt_size}`}</span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {a.categories.map((c) => (
                            <DisciplineBadge key={c.id} discipline={c.category_code}>
                              <span className="font-bold">{c.category_name}</span>
                              <span className="ml-1.5 opacity-70">{c.class_code} {c.class_name}</span>
                            </DisciplineBadge>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <p className="font-semibold">{rupiah(a.package.fee)}</p>
                        <p className="text-xs text-muted-foreground">{pricingTypeLabel(a.package.pricing_type, lang)}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <h2 className="mb-4 font-display text-2xl font-bold uppercase">{tr('Bukti Transfer', 'Receipts')}</h2>
          {roster.receipts.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">{tr('Belum ada bukti.', 'No receipts.')}</div>
          ) : (
            <ul className="divide-y rounded-lg border bg-card">
              {roster.receipts.map((r) => (
                <li key={r.id} className={`flex items-center gap-3 px-4 py-3 text-sm ${r.deleted_at ? 'opacity-60' : ''}`}>
                  <FileText size={18} className={`shrink-0 ${r.deleted_at ? 'text-muted-foreground' : 'text-crimson'}`} />
                  <div className="min-w-0 flex-1">
                    <p className={`truncate ${r.deleted_at ? 'line-through' : ''}`}>{r.file_name}</p>
                    <p className="text-xs text-muted-foreground">{formatSize(r.size_bytes)} · {formatDeadline(r.created_at, lang)}</p>
                    {r.deleted_at && (
                      <p className="mt-1 text-xs font-semibold text-crimson">
                        {tr('Dihapus pelatih', 'Deleted by coach')} · {formatDeadline(r.deleted_at, lang)}
                      </p>
                    )}
                  </div>
                  <a href={`${API_BASE}/admin/payments/${r.id}/content`} className="p-1.5 text-muted-foreground hover:text-foreground" aria-label={tr('Unduh', 'Download')}>
                    <Download size={16} />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <Modal open={newCode !== null} onClose={() => setNewCode(null)} title={tr('Kode Akses Baru', 'New Access Code')}>
        {newCode && <AccessCodeNotice code={newCode} dojoName={roster.dojo.name} />}
      </Modal>

      <Modal open={editingContact} onClose={() => setEditingContact(false)} title={tr('Ubah Kontak Dojo', 'Edit Dojo Contact')} wide>
        <ContactForm
          endpoint={`/admin/dojos/${roster.dojo.id}`}
          initial={{ coach_name: roster.dojo.coach_name, phone: roster.dojo.phone, email: roster.dojo.email, city: roster.dojo.city }}
          onCancel={() => setEditingContact(false)}
          onSaved={async () => {
            setEditingContact(false)
            await load()
          }}
        />
      </Modal>
    </div>
  )
}
