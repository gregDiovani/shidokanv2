'use client'

import Link from 'next/link'
import Image from 'next/image'
import { motion } from 'framer-motion'
import { CalendarDays, MapPin, Scale, Trophy } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { TOURNAMENT, tournamentPhase } from '@/lib/registration/event-info'

export default function TournamentHighlight() {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const phase = tournamentPhase()
  if (phase === 'over') return null

  const status = {
    'early-bird': tr('Pendaftaran dibuka s.d. 15 Januari 2027', 'Registration open until 15 January 2027'),
    normal: tr('Pendaftaran dibuka s.d. 15 Januari 2027', 'Registration open until 15 January 2027'),
    closed: tr('Pendaftaran sudah ditutup', 'Registration closed'),
  }[phase]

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
        className="relative mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 lg:grid-cols-5"
      >
        <div className="lg:col-span-3">
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-sm bg-crimson px-3 py-1 font-display text-xs font-semibold uppercase tracking-[0.2em] text-white">
              <Trophy size={14} /> {tr('Kejuaraan', 'Championship')}
            </span>
            <span className="font-display text-xs font-semibold uppercase tracking-[0.2em] text-crimson">{status}</span>
          </div>

          <h2 className="font-display text-5xl font-bold uppercase leading-[0.95] tracking-tight sm:text-6xl md:text-7xl">
            {TOURNAMENT.name}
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

          <div className="mt-10 flex flex-col gap-3 sm:flex-row">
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

        <div className="space-y-3 lg:col-span-2">
          {[
            { icon: CalendarDays, label: tr('Pertandingan', 'Competition'), value: TOURNAMENT.eventDate[lang], sub: tr('Pukul 10.00 WIB', '10:00 WIB') },
            { icon: MapPin, label: tr('Tempat', 'Venue'), value: TOURNAMENT.venue, sub: TOURNAMENT.venueAddress },
            { icon: Scale, label: tr('Timbang & Technical Meeting', 'Weigh-in & Technical Meeting'), value: TOURNAMENT.weighIn[lang], sub: tr('Pelatih/manajer wajib hadir', 'Coach/manager attendance required') },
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
      </motion.div>
    </section>
  )
}
