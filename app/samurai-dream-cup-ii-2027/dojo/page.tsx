import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import DojoDashboardBody from './PageBody'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Dashboard Dojo | Shidokan Indonesia',
  robots: { index: false, follow: false },
}

export default function DojoDashboardPage() {
  return (
    <>
      <Navbar />
      <main>
        <DojoDashboardBody />
      </main>
      <Footer />
    </>
  )
}
