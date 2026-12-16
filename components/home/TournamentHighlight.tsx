'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { motion } from 'framer-motion'
import { CalendarDays, MapPin, Scale, Trophy } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { TOURNAMENT, tournamentPhase } from '@/lib/registration/event-info'
import { RegisteredStatsLine } from '@/components/registration/RegisteredStats'

export default function TournamentHighlight() {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const [posterIndex, setPosterIndex] = useState(0)
  const phase = tournamentPhase()
  if (phase === 'over') return null

  const status = phase === 'closed'
    ? tr('Pendaftaran sudah ditutup', 'Registration closed')
    : tr('Pendaftaran dibuka s.d. 15 Januari 2027', 'Registration open until 15 January 2027')
  const poster = TOURNAMENT.posters[posterIndex]
  const slideAlt = (kind: string) => kind === 'venue'
    ? tr(`Arena ${TOURNAMENT.name} di ${TOURNAMENT.venue}`, `${TOURNAMENT.name} arena at ${TOURNAMENT.venue}`)
    : `Poster ${TOURNAMENT.name} ${TOURNAMENT.year}`

  return (
    <section className="relative overflow-hidden border-y border-crimson/30 bg-card px-4 py-20 sm:px-6 lg:px-8">
      {/* Lambang samar di latar, pola sama dengan CTABanner */}
      <div className="pointer-events-none absolute -right-20 -top-20 h-80 w-80 overflow-hidden rounded-full opacity-5 md:h-[28rem] md:w-[28rem]">
        <Image src="/images/shidokan-crest.webp" alt="" fill sizes="28rem" className="object-cover" />
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-crimson" />

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.6 }}
        className="relative mx-auto grid max-w-7xl grid-cols-1 items-start gap-12 lg:grid-cols-12"
      >
        {/* Poster */}
        <div className="mx-auto w-full max-w-md lg:col-span-5 lg:max-w-none">
          <a
            href={poster.src}
            target="_blank"
            rel="noopener noreferrer"
            className="group relative block aspect-[3/4] overflow-hidden rounded-lg border border-crimson/30 shadow-2xl"
            aria-label={poster.kind === 'venue' ? tr('Buka foto ukuran penuh', 'Open full-size photo') : tr('Buka poster ukuran penuh', 'Open full-size poster')}
          >
            <Image
              key={poster.src}
              src={poster.src}
              alt={slideAlt(poster.kind)}
              fill
              // Lebar kolom poster sebenarnya: maks. ~500px di desktop, 448px (max-w-md) di layar kecil.
              // Foto venue mendatar (16:9) di kotak tegak (3:4) dengan object-cover, jadi yang tampil hanya
              // bagian tengahnya: lebar gambar yang dibutuhkan ±2,4× lebar kotak. Tanpa ini Next mengirim
              // versi 640px yang lalu diperbesar browser sehingga terlihat pecah.
              sizes={
                poster.kind === 'venue'
                  ? '(min-width: 1024px) 1200px, (min-width: 448px) 1080px, 240vw'
                  : '(min-width: 1024px) 500px, (min-width: 448px) 448px, 100vw'
              }
              className="object-cover transition-transform duration-500 group-hover:scale-[1.02]"
            />
          </a>
          {TOURNAMENT.posters.length > 1 && (
            <div className="mt-3 flex justify-center gap-3">
              {TOURNAMENT.posters.map(({ src, kind }, i) => (
                <button
                  key={src}
                  onClick={() => setPosterIndex(i)}
                  aria-label={kind === 'venue' ? tr('Foto arena', 'Arena photo') : `Poster ${i + 1}`}
                  aria-pressed={i === posterIndex}
                  className={`relative aspect-[3/4] w-14 overflow-hidden rounded-sm border-2 transition ${i === posterIndex ? 'border-crimson' : 'border-transparent opacity-50 hover:opacity-100'
                    }`}
                >
                  <Image src={src} alt="" fill sizes="56px" className="object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Informasi */}
        <div className="lg:col-span-7">
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-sm bg-crimson px-3 py-1 font-display text-xs font-semibold uppercase tracking-[0.2em] text-white">
              <Trophy size={14} /> {tr('Kejuaraan', 'Championship')}
            </span>
            <span className="font-display text-xs font-semibold uppercase tracking-[0.2em] text-crimson">{status}</span>
          </div>

          <h2 className="font-display text-5xl font-bold uppercase leading-[0.95] tracking-tight sm:text-6xl">
            <span className="text-gold">{TOURNAMENT.name}</span>
            <br />
            <span className="text-crimson">{TOURNAMENT.year}</span>
          </h2>

          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
            {tr(
              'Kejuaraan resmi Perkumpulan Shidokan Honbu Indonesia. Nomor yang dipertandingkan: Kumite, Kata, dan Kickboxing, untuk peserta usia 6 tahun ke atas. Pendaftaran atlet dilakukan oleh pelatih dojo.',
              'Official championship of Perkumpulan Shidokan Honbu Indonesia. Events: Kumite, Kata, and Kickboxing, for participants aged 6 and above. Athletes are registered by their dojo coach.',
            )}
          </p>

          <div className="mt-6 flex flex-wrap gap-2">
            {TOURNAMENT.disciplines.map((d) => (
              <span key={d} className="rounded-sm border border-crimson/40 px-3 py-1 font-display text-sm uppercase tracking-wider text-foreground">
                {d}
              </span>
            ))}
          </div>

          {/* Muncul otomatis setelah minimal 5 dojo atau 30 atlet terdaftar. */}
          <RegisteredStatsLine className="mt-6" />

          <div className="mt-8 space-y-3">
            {[
              { icon: CalendarDays, label: tr('Pertandingan', 'Competition'), value: TOURNAMENT.eventDate[lang], sub: tr('Pukul 10.00 WIB', '10:00 WIB') },
              { icon: MapPin, label: tr('Tempat', 'Venue'), value: TOURNAMENT.venue, sub: TOURNAMENT.venueAddress },
              { icon: Scale, label: tr('Timbang & Technical Meeting', 'Weigh-in & Technical Meeting'), value: TOURNAMENT.weighIn[lang], sub: tr('', '') },
            ].map(({ icon: Icon, label, value, sub }) => (
              <div key={label} className="flex gap-4 rounded-lg border bg-background/60 p-5 backdrop-blur-sm">
                <Icon size={20} className="mt-0.5 shrink-0 text-crimson" />
                <div>
                  <p className="font-display text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
                  <p className="mt-1 font-display text-lg font-semibold uppercase tracking-wide">{value}</p>
                  <p className="text-sm text-muted-foreground">{sub}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            {phase !== 'closed' && (
              <Link
                href={TOURNAMENT.href}
                className="rounded-md bg-crimson px-8 py-4 text-center font-display text-sm font-bold uppercase tracking-widest text-white transition-colors hover:bg-crimson-dark"
              >
                {tr('Pendaftaran', 'Registration')}
              </Link>
            )}
            <Link
              href={TOURNAMENT.href}
              className="rounded-md border border-crimson/40 px-8 py-4 text-center font-display text-sm font-bold uppercase tracking-widest text-crimson transition-colors hover:bg-crimson/10"
            >
              {tr('Kelas Pertandingan', 'Divisions')}
            </Link>
          </div>
        </div>
      </motion.div>
    </section>
  )
}
