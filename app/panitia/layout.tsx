import type { Metadata } from 'next'

// Panel panitia tidak boleh diindeks mesin pencari.
export const metadata: Metadata = {
  title: 'Panel Panitia | Shidokan Indonesia',
  robots: { index: false, follow: false },
}

export default function PanitiaLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
