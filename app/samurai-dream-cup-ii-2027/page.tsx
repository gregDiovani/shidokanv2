import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import RegistrationPageBody from './PageBody'
import { EVENT_SLUG } from '@/lib/registration/api'
import { fetchPublicEvent } from '@/lib/registration/server'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Pendaftaran Turnamen | Shidokan Indonesia',
  description: 'Pendaftaran atlet turnamen Shidokan Indonesia: kelas pertandingan, biaya, dan login pelatih dojo.',
}

// HTML halaman disimpan maksimal 30 detik lalu dibuat ulang; status periode diperbarui lagi di browser.
export const revalidate = 30

export default async function RegistrationPage() {
  // Null bila backend tidak terjangkau dari server: halaman lalu mengambil data di browser.
  const initialEvent = await fetchPublicEvent(EVENT_SLUG)
  return (
    <>
      <Navbar />
      <main>
        <RegistrationPageBody initialEvent={initialEvent} />
      </main>
      <Footer />
    </>
  )
}
