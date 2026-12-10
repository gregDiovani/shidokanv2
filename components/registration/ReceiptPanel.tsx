'use client'

import { useRef, useState } from 'react'
import { Download, FileText, Trash2, Upload } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { api, API_BASE, errorMessage, newId, type Receipt } from '@/lib/registration/api'
import { formatDeadline, formatSize, RECEIPT_ACCEPT, RECEIPT_MAX_BYTES, rupiah } from '@/lib/registration/format'
import { Btn, Notice } from './ui'

interface Props {
  receipts: Receipt[]
  paymentInstructions: string
  totalFee: number
  canEdit: boolean
  onChanged: () => void
}

export default function ReceiptPanel({ receipts, paymentInstructions, totalFee, canEdit, onChanged }: Props) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const inputRef = useRef<HTMLInputElement>(null)
  // File + ID upload disimpan bersama: tombol "coba lagi" memakai ID yang sama (idempoten di server).
  const [pending, setPending] = useState<{ file: File; id: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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

  async function remove(r: Receipt) {
    if (!window.confirm(tr(`Hapus bukti "${r.file_name}"?`, `Delete receipt "${r.file_name}"?`))) return
    setBusy(true)
    setError('')
    try {
      await api(`/dojo/payments/${r.id}`, { method: 'DELETE' })
      onChanged()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border bg-card p-6">
        <p className="font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">
          {tr('Total biaya pendaftaran', 'Total registration fee')}
        </p>
        <p className="mt-1 font-display text-3xl font-bold text-crimson">{rupiah(totalFee)}</p>
        <div className="mt-5 whitespace-pre-line border-t pt-5 text-sm leading-relaxed text-muted-foreground">
          {paymentInstructions}
        </div>
      </div>

      <div className="rounded-lg border bg-card p-6">
        <h3 className="mb-1 text-xl font-bold uppercase">{tr('Bukti Transfer', 'Payment Receipts')}</h3>
        <p className="mb-5 text-sm text-muted-foreground">
          {tr('Boleh lebih dari satu file bila transfer dilakukan beberapa kali.', 'You may upload several files if you paid in multiple transfers.')}
        </p>

        {receipts.length === 0 ? (
          <p className="mb-5 text-sm text-muted-foreground">{tr('Belum ada bukti transfer.', 'No receipts yet.')}</p>
        ) : (
          <ul className="mb-5 divide-y rounded-md border">
            {receipts.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <FileText size={18} className="shrink-0 text-crimson" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-foreground">{r.file_name}</p>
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
                    onClick={() => remove(r)}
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
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-md border border-dashed bg-muted/40 px-4 py-6 text-center text-sm text-muted-foreground transition-colors hover:border-crimson/50">
              <Upload size={20} className="text-crimson" />
              <span>{pending ? pending.file.name : tr('Pilih file PDF / JPG / PNG (maks. 5 MB)', 'Choose PDF / JPG / PNG (max 5 MB)')}</span>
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
    </div>
  )
}
