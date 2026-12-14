'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { Notice } from './ui'

/** Kode akses hanya dikirim backend sekali (saat dibuat/reset), jadi panitia wajib menyalinnya sekarang. */
export default function AccessCodeNotice({ code, dojoName }: { code: string; dojoName: string }) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard bisa ditolak browser (mis. HTTP non-localhost); kode tetap bisa diseleksi manual.
    }
  }

  return (
    <Notice tone="warning" title={tr(`Kode akses ${dojoName}`, `Access code for ${dojoName}`)}>
      <p className="mb-3">
        {tr(
          'Salin dan kirim ke pelatih lewat jalur pribadi. Kode ini tidak akan ditampilkan lagi.',
          'Copy and send it to the coach privately. This code will not be shown again.',
        )}
      </p>
      <div className="flex items-center gap-2">
        <code className="flex-1 select-all break-all rounded-md border bg-background px-3 py-2 font-mono text-base text-foreground">{code}</code>
        <button onClick={copy} className="rounded-md border p-2.5 text-muted-foreground transition-colors hover:text-foreground" aria-label={tr('Salin', 'Copy')}>
          {copied ? <Check size={16} className="text-crimson" /> : <Copy size={16} />}
        </button>
      </div>
    </Notice>
  )
}
