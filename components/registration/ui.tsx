'use client'

import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, Loader2, X } from 'lucide-react'
import { cn } from '@/lib/utils'

// Komponen kecil portal pendaftaran. Semua warna memakai token tema (lihat THEME.md), bukan hex.

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-4 flex items-center gap-3', className)}>
      <span className="block h-px w-8 bg-crimson" />
      <span className="font-display text-sm font-semibold uppercase tracking-[0.2em] text-crimson">{children}</span>
    </div>
  )
}

export const inputClass =
  'w-full rounded-md border bg-muted px-4 py-2.5 font-sans text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50'

export function Field({
  label, htmlFor, hint, error, required, children, className,
}: {
  label: ReactNode
  htmlFor?: string
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-2 block font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">
        {label}
        {required && <span className="text-crimson"> *</span>}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 text-xs text-crimson">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

type ButtonVariant = 'primary' | 'outline' | 'ghost' | 'danger'

const buttonStyles: Record<ButtonVariant, string> = {
  primary: 'bg-crimson text-white hover:bg-crimson-dark',
  outline: 'border border-crimson/40 text-crimson hover:bg-crimson/10',
  ghost: 'border text-muted-foreground hover:bg-muted hover:text-foreground',
  danger: 'border border-crimson/40 bg-crimson/10 text-crimson hover:bg-crimson/20',
}

export function Btn({
  variant = 'primary', loading, className, children, disabled, size = 'md', ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; loading?: boolean; size?: 'sm' | 'md' }) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-md font-display font-semibold uppercase tracking-wider transition-[color,background-color,border-color,box-shadow,transform] duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100',
        size === 'md' ? 'px-5 py-3 text-sm' : 'px-3 py-1.5 text-xs',
        buttonStyles[variant],
        className,
      )}
    >
      {loading && <Loader2 size={16} className="animate-spin" />}
      {children}
    </button>
  )
}

export function Notice({
  tone = 'info', title, children, className,
}: { tone?: 'info' | 'error' | 'success' | 'warning'; title?: ReactNode; children?: ReactNode; className?: string }) {
  const Icon = tone === 'error' || tone === 'warning' ? AlertTriangle : tone === 'success' ? CheckCircle2 : Info
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex gap-3 rounded-md border p-4 text-sm',
        tone === 'error' || tone === 'warning' ? 'border-crimson/40 bg-crimson/10' : 'bg-card',
        className,
      )}
    >
      <Icon size={18} className={cn('mt-0.5 shrink-0', tone === 'info' ? 'text-muted-foreground' : 'text-crimson')} />
      <div className="min-w-0 space-y-1">
        {title && <p className="font-display font-semibold uppercase tracking-wide text-foreground">{title}</p>}
        {children && <div className="text-muted-foreground">{children}</div>}
      </div>
    </div>
  )
}

export function Badge({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'crimson' }) {
  return (
    <span
      className={cn(
        'inline-block rounded-sm px-2 py-0.5 text-xs font-semibold',
        tone === 'crimson' ? 'bg-crimson/10 text-crimson' : 'bg-muted text-muted-foreground',
      )}
    >
      {children}
    </span>
  )
}

// Warna pill dibedakan per disiplin supaya mudah dipindai. Hex eksplisit agar pasti ter-render.
const DISCIPLINE_STYLES: { match: RegExp; cls: string }[] = [
  { match: /kumite|full/i, cls: 'bg-crimson/15 text-crimson ring-crimson/30' },
  { match: /kata/i, cls: 'bg-[#f59e0b]/15 text-[#fbbf24] ring-[#f59e0b]/30' },
  { match: /kick/i, cls: 'bg-[#38bdf8]/15 text-[#7dd3fc] ring-[#38bdf8]/30' },
]

/** Pill kelas atlet, diberi warna sesuai disiplin (Kumite / Kata / Kickboxing). */
export function DisciplineBadge({ discipline, children }: { discipline: string; children: ReactNode }) {
  const cls = DISCIPLINE_STYLES.find((d) => d.match.test(discipline))?.cls ?? 'bg-muted text-muted-foreground ring-white/10'
  return (
    <span className={cn('inline-flex items-center rounded-md px-2 py-1 text-xs font-semibold ring-1 ring-inset', cls)}>
      {children}
    </span>
  )
}

export function Stat({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-5">
      <p className="font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-2xl font-bold tabular-nums text-foreground">{value}</p>
    </div>
  )
}

/** Notifikasi singkat di pojok bawah yang hilang sendiri. */
export function Toast({ message, onDone, ms = 4000 }: { message: string; onDone: () => void; ms?: number }) {
  useEffect(() => {
    if (!message) return
    const t = setTimeout(onDone, ms)
    return () => clearTimeout(t)
  }, [message, onDone, ms])

  if (!message) return null
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-6 z-70 flex justify-center sm:inset-x-auto sm:right-6">
      <div
        role="status"
        className="pointer-events-auto flex items-center gap-3 rounded-lg border border-white/10 bg-[#141414]/95 px-4 py-3 text-sm shadow-2xl backdrop-blur animate-in fade-in slide-in-from-bottom-4 duration-300"
      >
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-crimson/15 text-crimson">
          <CheckCircle2 size={16} />
        </span>
        <span className="text-foreground">{message}</span>
        <button onClick={onDone} aria-label="Tutup" className="ml-2 text-muted-foreground transition-colors hover:text-foreground">
          <X size={16} />
        </button>
      </div>
    </div>
  )
}

export function Modal({
  open, onClose, title, children, wide,
}: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  // Esc menutup modal dan scroll halaman di belakang dikunci selama modal terbuka.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-60 flex items-start justify-center overflow-y-auto bg-background/80 px-4 py-10 backdrop-blur-md animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        className={cn(
          'w-full rounded-xl border border-white/10 bg-card shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] animate-in fade-in zoom-in-95 slide-in-from-bottom-2 duration-200',
          wide ? 'max-w-3xl' : 'max-w-lg',
        )}
      >
        <div className="flex items-center justify-between border-b px-6 py-4">
          <h2 className="font-display text-lg font-bold uppercase tracking-wide">{title}</h2>
          <button onClick={onClose} aria-label="Tutup" className="text-muted-foreground transition-colors hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  )
}

/** Nomor halaman yang ditampilkan: awal, akhir, dan sekitar halaman aktif; celah jadi "…". */
function pageItems(page: number, total: number): (number | '…')[] {
  const keep = new Set([1, total, page - 1, page, page + 1].filter((p) => p >= 1 && p <= total))
  const sorted = [...keep].sort((a, b) => a - b)
  const out: (number | '…')[] = []
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push(p - sorted[i - 1] === 2 ? p - 1 : '…')
    out.push(p)
  })
  return out
}

export function Pagination({
  page, totalPages, onChange, summary,
}: { page: number; totalPages: number; onChange: (page: number) => void; summary?: ReactNode }) {
  if (totalPages <= 1) return null
  const base = 'inline-flex h-9 min-w-9 items-center justify-center rounded-md border px-2 text-sm tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40'
  return (
    <nav aria-label="Pagination" className="flex flex-col items-center justify-between gap-3 sm:flex-row">
      {summary && <p className="text-sm text-muted-foreground">{summary}</p>}
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label="Sebelumnya" disabled={page <= 1} onClick={() => onChange(page - 1)}
          className={cn(base, 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
          <ChevronLeft size={16} />
        </button>
        {pageItems(page, totalPages).map((p, i) =>
          p === '…' ? (
            <span key={`gap-${i}`} className="px-1 text-muted-foreground">…</span>
          ) : (
            <button key={p} type="button" aria-current={p === page ? 'page' : undefined} onClick={() => onChange(p)}
              className={cn(base, p === page
                ? 'border-crimson bg-crimson font-semibold text-white'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
              {p}
            </button>
          ),
        )}
        <button type="button" aria-label="Berikutnya" disabled={page >= totalPages} onClick={() => onChange(page + 1)}
          className={cn(base, 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
          <ChevronRight size={16} />
        </button>
      </div>
    </nav>
  )
}

export function LoadingScreen({ label }: { label: string }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center gap-3 text-muted-foreground">
      <Loader2 size={18} className="animate-spin" />
      <span className="font-display text-sm uppercase tracking-widest">{label}</span>
    </div>
  )
}
