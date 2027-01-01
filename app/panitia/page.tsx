'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, Download, FileText, Plus, Trash2, Upload } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { api, API_BASE, errorMessage, EVENT_SLUG, type AdminDojoRow, type PublicEvent } from '@/lib/registration/api'
import { formatDeadline, periodLabel, rupiah } from '@/lib/registration/format'
import { Badge, Btn, Eyebrow, Field, inputClass, LoadingScreen, Modal, Notice, Stat } from '@/components/registration/ui'
import PanitiaShell, { useAdminRole } from '@/components/registration/PanitiaShell'
import AccessCodeNotice from '@/components/registration/AccessCodeNotice'

export default function PanitiaPage() {
  return (
    <PanitiaShell>
      <PanitiaDashboard />
    </PanitiaShell>
  )
}

type SortKey = 'athletes' | 'disciplines' | 'fee' | 'name'

function PanitiaDashboard() {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const role = useAdminRole()

  const [event, setEvent] = useState<PublicEvent | null>(null)
  const [rows, setRows] = useState<AdminDojoRow[] | null>(null)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState({ category_id: '', class_id: '', has_receipts: '' })
  const [adding, setAdding] = useState(false)
  // Cari & urutkan di browser: jumlah dojo kecil, tidak perlu bolak-balik ke server.
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<SortKey>('athletes')

  const reloadEvent = useCallback(() => {
    api<PublicEvent>(`/events/${EVENT_SLUG}`).then(setEvent).catch((err) => setError(errorMessage(err)))
  }, [])

  useEffect(() => {
    reloadEvent()
  }, [reloadEvent])

  const load = useCallback(async () => {
    if (!event) return
    const q = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString()
    try {
      const res = await api<{ dojos: AdminDojoRow[] }>(`/admin/events/${event.id}/dojos${q ? `?${q}` : ''}`)
      setRows(res.dojos)
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [event, filters])

  useEffect(() => {
    load()
  }, [load])

  const visibleRows = useMemo(() => {
    if (!rows) return null
    const q = search.trim().toLowerCase()
    const found = q
      ? rows.filter((r) => [r.name, r.dojo_code, r.city, r.coach_name].some((v) => (v ?? '').toLowerCase().includes(q)))
      : rows
    const byName = (a: AdminDojoRow, b: AdminDojoRow) => a.name.localeCompare(b.name, 'id')
    const metric: Record<SortKey, (r: AdminDojoRow) => number> = {
      athletes: (r) => r.athletes,
      disciplines: (r) => r.disciplines,
      fee: (r) => Number(r.registration_fee),
      name: () => 0,
    }
    return [...found].sort((a, b) => metric[sort](b) - metric[sort](a) || byName(a, b))
  }, [rows, search, sort])

  const totals = useMemo(() => (visibleRows ?? []).reduce(
    (acc, r) => ({
      athletes: acc.athletes + r.athletes,
      disciplines: acc.disciplines + r.disciplines,
      fee: acc.fee + Number(r.registration_fee),
      withReceipts: acc.withReceipts + (r.receipts > 0 ? 1 : 0),
    }),
    { athletes: 0, disciplines: 0, fee: 0, withReceipts: 0 },
  ), [visibleRows])

  const classOptions = event?.categories.find((c) => c.id === filters.category_id)?.classes ?? []

  if (error && !event) return <Notice tone="error" title={tr('Gagal memuat', 'Failed to load')}>{error}</Notice>
  if (!event) return <LoadingScreen label={tr('Memuat event…', 'Loading event…')} />

  const period = periodLabel(event.period, lang)

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Eyebrow>{tr('Rekap Pendaftaran', 'Registration Summary')}</Eyebrow>
          <h1 className="font-display text-4xl font-bold uppercase leading-[1.05]">{event.name}</h1>
          <div className="mt-3"><Badge tone={period.tone === 'open' ? 'crimson' : 'muted'}>{period.text}</Badge></div>
        </div>
        <div className="flex flex-wrap gap-3">
          {role >= 2 && (
            <a
              href={`${API_BASE}/admin/events/${event.id}/access-codes.xlsx`}
              className="inline-flex items-center justify-center gap-2 rounded-md border px-5 py-3 font-display text-sm font-semibold uppercase tracking-wider transition-colors hover:bg-muted"
            >
              <Download size={16} /> {tr('Unduh Kode Akses', 'Download Access Codes')}
            </a>
          )}
          {role >= 2 && (
            <Btn variant="outline" onClick={() => setAdding(true)}><Plus size={16} /> {tr('Tambah dojo', 'Add dojo')}</Btn>
          )}
          <a
            href={`${API_BASE}/admin/events/${event.id}/report.xlsx`}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-crimson px-5 py-3 font-display text-sm font-semibold uppercase tracking-wider text-white transition-colors hover:bg-crimson-dark"
          >
            <Download size={16} /> {tr('Unduh Excel', 'Download Excel')}
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Dojo" value={visibleRows?.length ?? '—'} />
        <Stat label={tr('Atlet', 'Athletes')} value={totals.athletes} />
        <Stat label={tr('Total biaya', 'Total fee')} value={rupiah(totals.fee)} />
        <Stat label={tr('Dojo dengan bukti', 'Dojos with receipts')} value={totals.withReceipts} />
      </div>

      <HandbookCard eventId={event.id} slug={event.slug} handbook={event.handbook} onChanged={reloadEvent} />

      {/* Filter */}
      <div className="grid grid-cols-1 gap-4 rounded-lg border bg-card p-5 sm:grid-cols-3">
        <Field label={tr('Disiplin', 'Discipline')} htmlFor="f-cat">
          <select
            id="f-cat"
            value={filters.category_id}
            onChange={(e) => setFilters((f) => ({ ...f, category_id: e.target.value, class_id: '' }))}
            className={inputClass}
          >
            <option value="">{tr('Semua', 'All')}</option>
            {event.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label={tr('Kelas', 'Class')} htmlFor="f-class">
          <select
            id="f-class"
            value={filters.class_id}
            disabled={!filters.category_id}
            onChange={(e) => setFilters((f) => ({ ...f, class_id: e.target.value }))}
            className={inputClass}
          >
            <option value="">{tr('Semua', 'All')}</option>
            {classOptions.map((k) => <option key={k.id} value={k.id}>{k.code} · {k.name}</option>)}
          </select>
        </Field>
        <Field label={tr('Bukti transfer', 'Receipts')} htmlFor="f-rcpt">
          <select
            id="f-rcpt"
            value={filters.has_receipts}
            onChange={(e) => setFilters((f) => ({ ...f, has_receipts: e.target.value }))}
            className={inputClass}
          >
            <option value="">{tr('Semua', 'All')}</option>
            <option value="true">{tr('Sudah upload', 'Uploaded')}</option>
            <option value="false">{tr('Belum upload', 'Not uploaded')}</option>
          </select>
        </Field>
        <Field label={tr('Cari dojo', 'Search dojo')} htmlFor="f-search" className="sm:col-span-2">
          <input
            id="f-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr('Nama dojo, kode, kota, atau pelatih', 'Dojo name, code, city or coach')}
            className={inputClass}
          />
        </Field>
        <Field label={tr('Urutkan', 'Sort by')} htmlFor="f-sort">
          <select id="f-sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={inputClass}>
            <option value="athletes">{tr('Atlet terbanyak', 'Most athletes')}</option>
            <option value="disciplines">{tr('Disiplin terbanyak', 'Most disciplines')}</option>
            <option value="fee">{tr('Biaya terbesar', 'Highest fee')}</option>
            <option value="name">{tr('Nama dojo (A–Z)', 'Dojo name (A–Z)')}</option>
          </select>
        </Field>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      {/* Tabel dojo */}
      {visibleRows === null ? (
        <LoadingScreen label={tr('Memuat dojo…', 'Loading dojos…')} />
      ) : visibleRows.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
          {tr('Tidak ada dojo yang cocok.', 'No matching dojos.')}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left font-display text-xs uppercase tracking-wider text-muted-foreground">
                <th className="w-12 py-3 pl-5 pr-0 text-right">#</th>
                <th className="px-5 py-3">Dojo</th>
                <th className="px-5 py-3">{tr('Pelatih', 'Coach')}</th>
                <th className="px-5 py-3 text-right">{tr('Atlet', 'Athl.')}</th>
                <th className="px-5 py-3 text-right">{tr('Disiplin', 'Disc.')}</th>
                <th className="px-5 py-3 text-right">{tr('Biaya', 'Fee')}</th>
                <th className="px-5 py-3">{tr('Bukti', 'Receipts')}</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r, i) => (
                <tr key={r.dojo_registration_id} className="border-t transition-colors hover:bg-muted/50">
                  <td className="py-3 pl-5 pr-0 text-right tabular-nums text-muted-foreground">{i + 1}</td>
                  <td className="px-5 py-3">
                    <p className="font-semibold">{r.name}</p>
                    <p className="text-xs text-muted-foreground">{r.dojo_code} · {r.city}{!r.access_enabled && ` · ${tr('akses nonaktif', 'access disabled')}`}</p>
                  </td>
                  <td className="px-5 py-3 text-muted-foreground">
                    {r.coach_name}<br /><span className="text-xs">{r.phone}</span>
                  </td>
                  <td className="px-5 py-3 text-right">{r.athletes}</td>
                  <td className="px-5 py-3 text-right">{r.disciplines}</td>
                  <td className="px-5 py-3 text-right font-semibold">{rupiah(Number(r.registration_fee))}</td>
                  <td className="px-5 py-3">
                    {r.receipts > 0 ? <Badge tone="crimson">{r.receipts} file</Badge> : <Badge>{tr('Belum', 'None')}</Badge>}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Link href={`/panitia/dojo/${r.dojo_registration_id}`} className="inline-flex items-center text-crimson hover:underline">
                      {tr('Detail', 'Detail')} <ChevronRight size={14} />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title={tr('Tambah Dojo', 'Add Dojo')}>
        <AddDojoForm eventId={event.id} onDone={load} onClose={() => setAdding(false)} />
      </Modal>
    </div>
  )
}

function AddDojoForm({ eventId, onDone, onClose }: { eventId: string; onDone: () => void; onClose: () => void }) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const [form, setForm] = useState({ name: '', city: '', coach_name: '', phone: '' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  // Dojo yang sudah dibuat disimpan agar retry hanya mengulang langkah pendaftaran ke event, bukan membuat dojo ganda.
  const [createdDojoId, setCreatedDojoId] = useState<string | null>(null)
  const [accessCode, setAccessCode] = useState<string | null>(null)

  const fields: { key: keyof typeof form; id: string; en: string; max: number }[] = [
    { key: 'name', id: 'Nama dojo', en: 'Dojo name', max: 150 },
    { key: 'city', id: 'Kota', en: 'City', max: 100 },
    { key: 'coach_name', id: 'Nama pelatih', en: 'Coach name', max: 150 },
    { key: 'phone', id: 'No. HP pelatih', en: 'Coach phone', max: 30 },
  ]

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setSaving(true)
    try {
      let dojoId = createdDojoId
      if (!dojoId) {
        const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()]))
        const dojo = await api<{ id: string }>('/admin/dojos', { method: 'POST', json: body })
        dojoId = dojo.id
        setCreatedDojoId(dojoId)
      }
      const reg = await api<{ access_code: string }>(`/admin/events/${eventId}/dojo-registrations`, {
        method: 'POST',
        json: { dojo_id: dojoId },
      })
      setAccessCode(reg.access_code)
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (accessCode) {
    return (
      <div className="space-y-6">
        <AccessCodeNotice code={accessCode} dojoName={form.name} />
        <div className="flex justify-end"><Btn onClick={onClose}>{tr('Selesai', 'Done')}</Btn></div>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {fields.map((f) => (
        <Field key={f.key} label={lang === 'id' ? f.id : f.en} htmlFor={`add-${f.key}`} required={f.key === 'name' || f.key === 'city'}>
          <input
            id={`add-${f.key}`}
            required={f.key === 'name' || f.key === 'city'}
            maxLength={f.max}
            disabled={!!createdDojoId}
            value={form[f.key]}
            onChange={(e) => setForm((p) => ({ ...p, [f.key]: e.target.value }))}
            className={inputClass}
          />
        </Field>
      ))}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-3">
        <Btn type="button" variant="ghost" onClick={onClose} disabled={saving}>{tr('Batal', 'Cancel')}</Btn>
        <Btn type="submit" loading={saving}>{createdDojoId ? tr('Coba daftarkan lagi', 'Retry registration') : tr('Simpan', 'Save')}</Btn>
      </div>
    </form>
  )
}

function HandbookCard({
  eventId, slug, handbook, onChanged,
}: { eventId: string; slug: string; handbook: PublicEvent['handbook']; onChanged: () => void }) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function upload(file: File | undefined) {
    setError('')
    if (!file) return
    if (file.type !== 'application/pdf') { setError(tr('Hanya file PDF.', 'PDF files only.')); return }
    setBusy(true)
    try {
      const form = new FormData()
      form.append('file', file)
      await api(`/admin/events/${eventId}/handbook`, { method: 'POST', body: form })
      if (inputRef.current) inputRef.current.value = ''
      onChanged()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!window.confirm(tr('Hapus file Technical Handbook?', 'Delete the Technical Handbook file?'))) return
    setBusy(true)
    setError('')
    try {
      await api(`/admin/events/${eventId}/handbook`, { method: 'DELETE' })
      onChanged()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg border bg-card p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-crimson/10 text-crimson">
            <FileText size={18} />
          </span>
          <div>
            <p className="font-display font-semibold uppercase tracking-wide">Technical Handbook (PDF)</p>
            <p className="text-sm text-muted-foreground">
              {handbook
                ? `${tr('Terunggah', 'Uploaded')} · ${tr('diperbarui', 'updated')} ${formatDeadline(handbook.updated_at, lang)}`
                : tr('Belum ada file. Unggah agar muncul di halaman juklak.', 'No file yet. Upload it to show on the handbook page.')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {handbook && (
            <a href={`${API_BASE}/events/${slug}/handbook`} target="_blank" rel="noopener noreferrer">
              <Btn variant="ghost" size="sm"><Download size={14} /> {tr('Lihat', 'View')}</Btn>
            </a>
          )}
          <Btn variant="outline" size="sm" onClick={() => inputRef.current?.click()} loading={busy}>
            <Upload size={14} /> {handbook ? tr('Ganti file', 'Replace') : tr('Unggah PDF', 'Upload PDF')}
          </Btn>
          {handbook && <Btn variant="danger" size="sm" onClick={remove} disabled={busy}><Trash2 size={14} /></Btn>}
          <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} />
        </div>
      </div>
      {error && <Notice tone="error" className="mt-4">{error}</Notice>}
    </div>
  )
}
