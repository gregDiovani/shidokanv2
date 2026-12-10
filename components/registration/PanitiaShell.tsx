'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { LogOut } from 'lucide-react'
import { api, setCsrfToken, type SessionInfo } from '@/lib/registration/api'
import { useLanguage } from '@/lib/i18n'
import LanguageToggle from '@/components/LanguageToggle'
import { Btn, LoadingScreen } from './ui'

const AdminRoleContext = createContext<number>(1)
/** 1 = admin (lihat data), 2 = superadmin (kelola dojo & kode akses). */
export const useAdminRole = () => useContext(AdminRoleContext)

export default function PanitiaShell({ children }: { children: ReactNode }) {
  const router = useRouter()
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const [role, setRole] = useState<number | null>(null)

  // Cek sesi di server, bukan di localStorage: sesi admin bisa gugur karena idle 30 menit atau reset password.
  useEffect(() => {
    api<SessionInfo>('/auth/session')
      .then((s) => {
        if (s.role !== 'ADMIN') throw new Error('bukan admin')
        setCsrfToken(s.csrf_token)
        setRole(Number(s.scope.admin_role))
      })
      .catch(() => router.replace('/panitia/login'))
  }, [router])

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {
      // Sesi mungkin sudah habis; tetap keluar.
    }
    setCsrfToken(null)
    router.replace('/panitia/login')
  }

  if (role === null) return <LoadingScreen label={tr('Memeriksa sesi…', 'Checking session…')} />

  return (
    <AdminRoleContext.Provider value={role}>
      <header className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/panitia" className="font-display text-xl font-bold uppercase tracking-widest">
            Shidokan<span className="text-crimson">.Panitia</span>
          </Link>
          <div className="flex items-center gap-4">
            <span className="hidden text-xs uppercase tracking-wider text-muted-foreground sm:inline">
              {role >= 2 ? 'Superadmin' : 'Admin'}
            </span>
            <LanguageToggle />
            <Btn variant="ghost" size="sm" onClick={logout}><LogOut size={14} /> {tr('Keluar', 'Sign out')}</Btn>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">{children}</main>
    </AdminRoleContext.Provider>
  )
}
