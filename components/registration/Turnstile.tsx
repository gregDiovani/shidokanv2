'use client'

import { useEffect, useRef, useState } from 'react'
import { ApiError } from '@/lib/registration/api'

/**
 * Widget Cloudflare Turnstile. Hanya dipasang setelah backend meminta captcha
 * (beberapa kali login salah); site key datang dari respons backend.
 * Token sekali pakai: setelah tiap percobaan login, remount widget (ganti `key`) untuk token baru.
 */

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  remove: (id: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let scriptPromise: Promise<TurnstileApi> | null = null

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT_SRC
    s.async = true
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile')))
    s.onerror = () => {
      scriptPromise = null
      reject(new Error('turnstile'))
    }
    document.head.appendChild(s)
  })
  return scriptPromise
}

export default function Turnstile({
  siteKey,
  lang,
  onToken,
  onLoadError,
}: {
  siteKey: string
  lang: 'id' | 'en'
  onToken: (token: string | null) => void
  onLoadError?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  // Callback terbaru tanpa merender ulang widget setiap parent render.
  const cb = useRef({ onToken, onLoadError })
  cb.current = { onToken, onLoadError }

  useEffect(() => {
    let id: string | null = null
    let cancelled = false
    loadTurnstile()
      .then((t) => {
        if (cancelled || !ref.current) return
        id = t.render(ref.current, {
          sitekey: siteKey,
          theme: 'dark',
          language: lang,
          callback: (token: string) => cb.current.onToken(token),
          'expired-callback': () => cb.current.onToken(null),
          'error-callback': () => cb.current.onToken(null),
        })
      })
      .catch(() => cb.current.onLoadError?.())
    return () => {
      cancelled = true
      if (id && window.turnstile) window.turnstile.remove(id)
    }
  }, [siteKey, lang])

  return <div ref={ref} className="min-h-[65px]" />
}

/**
 * State captcha untuk form login: aktif begitu backend mengirim site key di detail error
 * (401 setelah beberapa kali salah, atau 403 CAPTCHA_REQUIRED/CAPTCHA_INVALID).
 */
export function useLoginCaptcha() {
  const [siteKey, setSiteKey] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const [loadFailed, setLoadFailed] = useState(false)

  function afterError(err: unknown) {
    const key = err instanceof ApiError ? err.details?.captcha_site_key : undefined
    if (typeof key === 'string') setSiteKey(key)
    if (typeof key === 'string' || siteKey) {
      // Token sudah terpakai: minta yang baru.
      setToken(null)
      setNonce((n) => n + 1)
    }
  }

  return {
    /** Tombol masuk dinonaktifkan sampai captcha selesai. */
    waiting: !!siteKey && !token,
    payload: token ? { captcha_token: token } : {},
    afterError,
    widget(lang: 'id' | 'en') {
      if (!siteKey) return null
      return (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {lang === 'id'
              ? 'Beberapa percobaan salah. Selesaikan verifikasi keamanan di bawah sebelum mencoba lagi.'
              : 'Several failed attempts. Complete the security check below before trying again.'}
          </p>
          <Turnstile key={nonce} siteKey={siteKey} lang={lang} onToken={setToken} onLoadError={() => setLoadFailed(true)} />
          {loadFailed && (
            <p className="text-sm text-crimson">
              {lang === 'id'
                ? 'Verifikasi keamanan gagal dimuat. Periksa koneksi atau matikan pemblokir iklan, lalu muat ulang halaman.'
                : 'The security check failed to load. Check your connection or disable ad blockers, then reload.'}
            </p>
          )}
        </div>
      )
    },
  }
}
