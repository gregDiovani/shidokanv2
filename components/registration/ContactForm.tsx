'use client'

import { useState } from 'react'
import { useLanguage } from '@/lib/i18n'
import { api, errorMessage } from '@/lib/registration/api'
import { Btn, Field, inputClass, Notice } from './ui'

export interface Contact {
  coach_name: string
  phone: string
  email: string
  city: string
}

interface Props {
  /** Endpoint PATCH: '/dojo/profile' (pelatih) atau '/admin/dojos/{id}' (panitia). */
  endpoint: string
  initial: Contact
  onSaved: () => void
  /** Tanpa onCancel tombol Batal disembunyikan (form tampil langsung di halaman). */
  onCancel?: () => void
  /** Nama, WhatsApp, dan kota wajib diisi (form 'lengkapi kontak' di dashboard pelatih). */
  requireMain?: boolean
}

export default function ContactForm({ endpoint, initial, onSaved, onCancel, requireMain }: Props) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const [form, setForm] = useState<Contact>({
    coach_name: initial.coach_name,
    phone: initial.phone,
    email: initial.email,
    city: initial.city,
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Nilai '-' adalah penanda "belum diisi" dari seed; tampilkan sebagai kosong agar mudah diedit.
  const clean = (v: string) => (v.trim() === '-' ? '' : v)
  const set = (k: keyof Contact) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((p) => ({ ...p, [k]: e.target.value }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      await api(endpoint, { method: 'PATCH', json: form })
      onSaved()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={tr('Nama instruktur / kepala dojo', 'Instructor / head coach name')} required={requireMain}>
          <input className={inputClass} value={clean(form.coach_name)} onChange={set('coach_name')} maxLength={150} required={requireMain} autoComplete="name" />
        </Field>
        <Field label={tr('Nomor WhatsApp', 'WhatsApp number')} required={requireMain}>
          <input className={inputClass} value={clean(form.phone)} onChange={set('phone')} maxLength={30} required={requireMain} inputMode="tel" placeholder="08xx atau +62xx" />
        </Field>
        <Field label="Email">
          <input className={inputClass} value={clean(form.email)} onChange={set('email')} maxLength={254} inputMode="email" type="email" placeholder="nama@email.com" />
        </Field>
        <Field label={tr('Kota', 'City')} required={requireMain}>
          <input className={inputClass} value={clean(form.city)} onChange={set('city')} maxLength={100} required={requireMain} autoComplete="address-level2" />
        </Field>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <div className="flex justify-end gap-3">
        {onCancel && <Btn type="button" variant="ghost" onClick={onCancel} disabled={saving}>{tr('Batal', 'Cancel')}</Btn>}
        <Btn type="submit" loading={saving}>{tr('Simpan', 'Save')}</Btn>
      </div>
    </form>
  )
}
