'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLanguage } from '@/lib/i18n'
import { api, ApiError, errorMessage, setCsrfToken, type SessionInfo } from '@/lib/registration/api'
import { Btn, Field, inputClass, Notice } from '@/components/registration/ui'
import { useLoginCaptcha } from '@/components/registration/Turnstile'

export default function PanitiaLoginPage() {
  const router = useRouter()
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const captcha = useLoginCaptcha()

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const s = await api<SessionInfo>('/auth/admin/login', { method: 'POST', json: { username, password, ...captcha.payload } })
      setCsrfToken(s.csrf_token)
      router.replace('/panitia')
    } catch (err) {
      captcha.afterError(err)
      setError(err instanceof ApiError && err.status === 401
        ? tr('Username atau password salah.', 'Wrong username or password.')
        : errorMessage(err))
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-16">
      <div className="w-full max-w-md">
        <div className="mb-10 text-center">
          <Link href="/" className="font-display text-2xl font-bold uppercase tracking-widest">
            Shidokan<span className="text-crimson">.ID</span>
          </Link>
          <div className="mb-2 mt-4 flex items-center justify-center gap-3">
            <span className="block h-px w-8 bg-crimson" />
            <span className="font-display text-xs font-semibold uppercase tracking-[0.2em] text-crimson">
              {tr('Panel Panitia', 'Organiser Panel')}
            </span>
            <span className="block h-px w-8 bg-crimson" />
          </div>
          <h1 className="font-display text-2xl font-bold uppercase tracking-tight">{tr('Masuk', 'Sign In')}</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 rounded-lg border bg-card p-8">
          <Field label="Username" htmlFor="username" required>
            <input id="username" required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Password" htmlFor="password" required>
            <input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          </Field>
          {error && <Notice tone="error">{error}</Notice>}
          {captcha.widget(lang)}
          <Btn type="submit" loading={loading} disabled={captcha.waiting} className="w-full">{tr('Masuk', 'Sign in')}</Btn>
        </form>
      </div>
    </div>
  )
}
