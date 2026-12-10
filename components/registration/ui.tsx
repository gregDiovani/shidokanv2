'use client'

import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react'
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
        'inline-flex items-center justify-center gap-2 rounded-md font-display font-semibold uppercase tracking-wider transition-colors disabled:cursor-not-allowed disabled:opacity-50',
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

export function Stat({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-5">
      <p className="font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-2xl font-bold text-foreground">{value}</p>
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
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-background/80 px-4 py-10 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        className={cn('w-full rounded-lg border bg-card shadow-2xl', wide ? 'max-w-3xl' : 'max-w-lg')}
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

export function LoadingScreen({ label }: { label: string }) {
  return (
    <div className="flex min-h-[50vh] items-center justify-center gap-3 text-muted-foreground">
      <Loader2 size={18} className="animate-spin" />
      <span className="font-display text-sm uppercase tracking-widest">{label}</span>
    </div>
  )
}
