import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import RegistrationPageBody from './PageBody'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Pendaftaran Turnamen | Shidokan Indonesia',
  description: 'Pendaftaran atlet turnamen Shidokan Indonesia: kelas pertandingan, biaya, dan login pelatih dojo.',
}

export default function RegistrationPage() {
  return (
    <>
      <Navbar />
      <main>
        <RegistrationPageBody />
      </main>
      <Footer />
    </>
  )
}
