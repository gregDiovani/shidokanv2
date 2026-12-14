import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import JuklakBody from './JuklakBody'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Technical Handbook (Juklak) | Shidokan Indonesia',
  description: 'Juklak Samurai Dream Cup II: kategori & kelas, biaya, rekening, dan unduhan Technical Handbook resmi.',
}

export default function JuklakPage() {
  return (
    <>
      <Navbar />
      <main>
        <JuklakBody />
      </main>
      <Footer />
    </>
  )
}
