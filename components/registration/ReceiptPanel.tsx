'use client'

import { useRef, useState } from 'react'
import { Check, Copy, Download, FileText, Trash2, Upload } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { api, API_BASE, errorMessage, newId, type Receipt } from '@/lib/registration/api'
import { formatDeadline, formatSize, RECEIPT_ACCEPT, RECEIPT_MAX_BYTES, rupiah } from '@/lib/registration/format'
import { Btn, Modal, Notice } from './ui'
import { ReceiptLink } from './ReceiptViewer'

interface Props {
  receipts: Receipt[]
  paymentInstructions: string
  totalFee: number
  canEdit: boolean
  onChanged: () => void
}

/**
 * Instruksi pembayaran disimpan sebagai teks bebas ("Bank: …", "No. rekening: …", "Atas nama: …").
 * Baris yang dikenali ditampilkan terstruktur; bila format tidak cocok, teks asli ditampilkan apa adanya.
 */
function parseBank(text: string) {
  const out = { bank: '', account: '', holder: '', rest: '' }
  const rest: string[] = []
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([^:]+):\s*(.+)$/)
    const key = m?.[1].toLowerCase() ?? ''
    if (m && /^bank$/.test(key.trim())) out.bank = m[2].trim()
    else if (m && /rek|account/.test(key)) out.account = m[2].trim()
    else if (m && /atas nama|a\.?n\.?$|holder|name/.test(key)) out.holder = m[2].trim()
    else if (line.trim()) rest.push(line.trim())
  }
  out.rest = rest.join('\n')
  return out.account ? out : null
}

/** Logo bank di public/images/bank/. Logo sudah memuat nama bank, jadi ditampilkan menggantikan teks nama. */
const BANK_LOGOS: { match: RegExp; src: string }[] = [
  { match: /sinarmas/i, src: '/images/bank/sinarmas.png' },
]

/** Tampilkan logo bank bila ada; kalau tidak ada atau gagal dimuat, tampilkan nama bank sebagai teks. */
function BankName({ name }: { name: string }) {
  const [failed, setFailed] = useState(false)
  const logo = BANK_LOGOS.find((b) => b.match.test(name))
  if (logo && !failed) {
    return (
      <span className="inline-flex h-10 items-center rounded-md bg-white px-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- logo statis dengan fallback onError */}
        <img src={logo.src} alt={name} className="h-6 w-auto object-contain" onError={() => setFailed(true)} />
      </span>
    )
  }
  return <span className="font-display text-lg font-semibold uppercase tracking-wide text-foreground">{name}</span>
}

function CopyButton({ value }: { value: string }) {
  const { lang } = useLanguage()
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // clipboard tidak tersedia (mis. bukan HTTPS); pengguna masih bisa menyalin manual.
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
        copied ? 'border-crimson/50 bg-crimson/15 text-crimson' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      }`}
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? (lang === 'id' ? 'Tersalin' : 'Copied') : (lang === 'id' ? 'Salin' : 'Copy')}
    </button>
  )
}

export default function ReceiptPanel({ receipts, paymentInstructions, totalFee, canEdit, onChanged }: Props) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const inputRef = useRef<HTMLInputElement>(null)
  // File + ID upload disimpan bersama: tombol "coba lagi" memakai ID yang sama (idempoten di server).
  const [pending, setPending] = useState<{ file: File; id: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [deleting, setDeleting] = useState<Receipt | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const bank = parseBank(paymentInstructions)

  function pickFile(file: File | undefined) {
    setError('')
    if (!file) return
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) {
      setError(tr('Hanya file PDF, JPG, atau PNG.', 'Only PDF, JPG, or PNG files.'))
      return
    }
    if (file.size > RECEIPT_MAX_BYTES) {
      setError(tr(`Ukuran maksimal ${formatSize(RECEIPT_MAX_BYTES)}.`, `Max size is ${formatSize(RECEIPT_MAX_BYTES)}.`))
      return
    }
    setPending({ file, id: newId() })
  }

  async function upload() {
    if (!pending) return
    setBusy(true)
    setError('')
    try {
      const form = new FormData()
      form.append('id', pending.id)
      form.append('file', pending.file)
      await api('/dojo/payments', { method: 'POST', body: form })
      setPending(null)
      if (inputRef.current) inputRef.current.value = ''
      onChanged()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Error hapus ditampilkan di dalam dialog supaya pelatih tahu bukti mana yang gagal dihapus.
  async function confirmRemove() {
    if (!deleting) return
    setBusy(true)
    setDeleteError('')
    try {
      await api(`/dojo/payments/${deleting.id}`, { method: 'DELETE' })
      setDeleting(null)
      onChanged()
    } catch (err) {
      setDeleteError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-lg border border-crimson/40 bg-card">
        <div className="p-6">
          <p className="font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">
            {tr('Total yang harus ditransfer', 'Amount to transfer')}
          </p>
          <div className="mt-1 flex items-center justify-between gap-3">
            <p className="font-display text-3xl font-bold tabular-nums text-crimson">{rupiah(totalFee)}</p>
            {totalFee > 0 && <CopyButton value={String(totalFee)} />}
          </div>
          {canEdit && (
            // Nominal transfer tidak dicatat sistem; pengecekan selisih tetap oleh pelatih dan panitia.
            <Notice className="mt-4" title={tr('Perubahan setelah transfer', 'Changes after transfer')}>
              {tr(
                'Apabila ada penambahan atau perubahan atlet setelah transfer, mohon periksa kembali total biaya dan transfer selisihnya.',
                'If athletes are added or changed after you transfer, please re-check the total and transfer the difference.',
              )}
            </Notice>
          )}
        </div>

        <div className="border-t border-crimson/20 bg-crimson/5 p-6">
          <p className="mb-4 font-display text-xs font-semibold uppercase tracking-[0.15em] text-crimson">
            {tr('Transfer ke rekening', 'Transfer to')}
          </p>
          {bank ? (
            <dl className="space-y-4">
              {bank.bank && (
                <div>
                  <dt className="mb-1 text-xs text-muted-foreground">Bank</dt>
                  <dd><BankName name={bank.bank} /></dd>
                </div>
              )}
              {bank.account && (
                <div>
                  <dt className="text-xs text-muted-foreground">{tr('No. rekening', 'Account no.')}</dt>
                  <dd className="flex items-center justify-between gap-3">
                    <span className="font-display text-2xl font-bold tabular-nums tracking-wider text-foreground">{bank.account}</span>
                    <CopyButton value={bank.account.replace(/\D/g, '')} />
                  </dd>
                </div>
              )}
              {bank.holder && (
                <div>
                  <dt className="text-xs text-muted-foreground">{tr('Atas nama', 'Account holder')}</dt>
                  <dd className="font-semibold text-foreground">{bank.holder}</dd>
                </div>
              )}
              {bank.rest && <div className="whitespace-pre-line text-sm text-muted-foreground">{bank.rest}</div>}
            </dl>
          ) : (
            <div className="whitespace-pre-line text-sm leading-relaxed text-foreground">{paymentInstructions}</div>
          )}
        </div>
      </div>

      <div className="rounded-lg border bg-card p-6">
        <h3 className="mb-1 text-xl font-bold uppercase">{tr('Bukti Transfer', 'Payment Receipts')}</h3>
        <Notice className="mb-5 mt-3" title={tr('Bisa unggah lebih dari satu bukti', 'Multiple receipts allowed')}>
          {tr(
            'Apabila transfer dilakukan beberapa kali, unggah setiap bukti transfer satu per satu. Bukti yang sudah diunggah tidak akan tertimpa.',
            'If you paid in several transfers, upload each receipt one at a time. Earlier receipts are kept.',
          )}
        </Notice>

        {receipts.length === 0 ? (
          <p className="mb-5 text-sm text-muted-foreground">{tr('Belum ada bukti transfer.', 'No receipts yet.')}</p>
        ) : (
          <ul className="mb-5 divide-y rounded-md border">
            {receipts.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-3 text-sm transition-colors hover:bg-white/2">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-crimson/10 text-crimson">
                  <FileText size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <ReceiptLink receipt={r} url={`${API_BASE}/dojo/payments/${r.id}/content`} className="text-foreground" />
                  <p className="text-xs text-muted-foreground">{formatSize(r.size_bytes)} · {formatDeadline(r.created_at, lang)}</p>
                </div>
                <a
                  href={`${API_BASE}/dojo/payments/${r.id}/content`}
                  className="p-1.5 text-muted-foreground transition-colors hover:text-foreground"
                  aria-label={tr('Unduh', 'Download')}
                >
                  <Download size={16} />
                </a>
                {canEdit && (
                  <button
                    onClick={() => { setDeleteError(''); setDeleting(r) }}
                    disabled={busy}
                    className="p-1.5 text-muted-foreground transition-colors hover:text-crimson disabled:opacity-50"
                    aria-label={tr('Hapus', 'Delete')}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canEdit ? (
          <div className="space-y-3">
            <label
              onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files?.[0]) }}
              className={`flex cursor-pointer flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-8 text-center text-sm transition-all duration-200 ${
                dragging
                  ? 'scale-[1.01] border-crimson bg-crimson/10 text-foreground'
                  : pending
                    ? 'border-crimson/50 bg-crimson/5 text-foreground'
                    : 'bg-muted/40 text-muted-foreground hover:border-crimson/50 hover:bg-muted/70'
              }`}
            >
              <span className="flex size-11 items-center justify-center rounded-full bg-crimson/15 text-crimson">
                {pending ? <FileText size={20} /> : <Upload size={20} />}
              </span>
              {pending ? (
                <span className="max-w-full">
                  <span className="block truncate font-medium">{pending.file.name}</span>
                  <span className="text-xs text-muted-foreground">{formatSize(pending.file.size)} · {tr('klik untuk ganti', 'click to change')}</span>
                </span>
              ) : (
                <span>
                  <span className="block font-medium text-foreground">{tr('Tarik file ke sini atau klik untuk memilih', 'Drop a file here or click to browse')}</span>
                  <span className="text-xs">PDF / JPG / PNG · {tr('maks.', 'max')} 5 MB</span>
                </span>
              )}
              <input
                ref={inputRef}
                type="file"
                accept={RECEIPT_ACCEPT}
                className="sr-only"
                onChange={(e) => pickFile(e.target.files?.[0])}
              />
            </label>
            {pending && (
              <Btn onClick={upload} loading={busy} className="w-full">{tr('Unggah bukti', 'Upload receipt')}</Btn>
            )}
          </div>
        ) : (
          <Notice>{tr('Unggah/hapus bukti hanya bisa selama pendaftaran dibuka.', 'Uploading/deleting receipts is only possible while registration is open.')}</Notice>
        )}
        {error && <Notice tone="error" className="mt-3">{error}</Notice>}
      </div>

      <Modal open={deleting !== null} onClose={() => setDeleting(null)} title={tr('Hapus Bukti Transfer', 'Delete Receipt')}>
        <p className="mb-4 text-sm text-muted-foreground">
          {tr('Hapus bukti transfer ini dari daftar? Tindakan ini tidak bisa dibatalkan.', 'Remove this receipt from the list? This cannot be undone.')}
        </p>
        {deleting && (
          <div className="mb-6 flex items-center gap-3 rounded-md border px-4 py-3 text-sm">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-crimson/10 text-crimson">
              <FileText size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-foreground">{deleting.file_name}</p>
              <p className="text-xs text-muted-foreground">{formatSize(deleting.size_bytes)} · {formatDeadline(deleting.created_at, lang)}</p>
            </div>
          </div>
        )}
        {deleteError && <Notice tone="error" className="mb-4">{deleteError}</Notice>}
        <div className="flex justify-end gap-3">
          <Btn variant="ghost" onClick={() => setDeleting(null)} disabled={busy}>{tr('Batal', 'Cancel')}</Btn>
          <Btn variant="primary" onClick={confirmRemove} loading={busy}>{tr('Hapus', 'Delete')}</Btn>
        </div>
      </Modal>
    </div>
  )
}
