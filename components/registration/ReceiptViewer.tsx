'use client'

import { useState } from 'react'
import { Download, ExternalLink } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import type { Receipt } from '@/lib/registration/api'
import { Modal } from './ui'

/**
 * Nama file bukti yang bisa diklik untuk dilihat tanpa mengunduh.
 * Gambar tampil di modal; PDF dibuka di tab baru (viewer PDF bawaan browser, juga di HP).
 */
export function ReceiptLink({ receipt, url, className }: { receipt: Receipt; url: string; className?: string }) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'en' ? en : id)
  const [open, setOpen] = useState(false)
  const view = `${url}?inline=1`
  const isImage = receipt.mime_type.startsWith('image/')

  return (
    <>
      {isImage ? (
        <button type="button" onClick={() => setOpen(true)} className={`block max-w-full truncate text-left hover:underline ${className ?? ''}`}>
          {receipt.file_name}
        </button>
      ) : (
        <a href={view} target="_blank" rel="noopener noreferrer" className={`block truncate hover:underline ${className ?? ''}`}>
          {receipt.file_name}
        </a>
      )}

      {isImage && (
        <Modal open={open} onClose={() => setOpen(false)} title={tr('Bukti Transfer', 'Receipt')} wide>
          {/* eslint-disable-next-line @next/next/no-img-element -- file privat dari API, bukan aset statis */}
          <img src={view} alt={receipt.file_name} className="mx-auto max-h-[70vh] w-auto rounded-md bg-black/20 object-contain" />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="min-w-0 truncate text-muted-foreground">{receipt.file_name}</p>
            <div className="flex gap-4">
              <a href={view} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground">
                <ExternalLink size={14} /> {tr('Buka di tab baru', 'Open in new tab')}
              </a>
              <a href={url} className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground">
                <Download size={14} /> {tr('Unduh', 'Download')}
              </a>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
