import type { Metadata } from 'next'
import PrintRosterBody from './PrintRosterBody'

export const metadata: Metadata = {
  title: 'Daftar Peserta | Shidokan Indonesia',
  robots: { index: false, follow: false },
}

// Tanpa Navbar/Footer: halaman ini untuk dicetak atau disimpan sebagai PDF.
export default function PrintRosterPage() {
  return <PrintRosterBody />
}
