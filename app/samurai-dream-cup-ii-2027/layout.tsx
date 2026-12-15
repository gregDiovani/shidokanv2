import Image from 'next/image'
import type { ReactNode } from 'react'

/**
 * Latar khas Samurai Dream Cup untuk seluruh portal (info, juklak, dashboard dojo).
 * `isolate` membuat stacking context sendiri: tanpa itu, latar -z-10 tertutup warna <body>
 * (html & body sama-sama punya background, jadi body tidak transparan).
 */
export default function TournamentLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate min-h-screen">
      {/* Tidak ikut tercetak: halaman cetak daftar peserta harus putih bersih. */}
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-[#0A0A0A] print:hidden">
        <Image
          src="/images/samurai-dream-cup/background.webp"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-center"
        />
        {/* Overlay: gelap di tengah (area konten) agar teks terbaca, tepi tetap menampilkan sapuan merah/emas. */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(10,10,10,0.55)_0%,rgba(10,10,10,0.25)_60%,rgba(10,10,10,0)_100%)]" />
      </div>
      {children}
    </div>
  )
}
