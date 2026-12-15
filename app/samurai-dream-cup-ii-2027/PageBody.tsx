'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { ChevronDown, KeyRound } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { REGISTRATION_PATH, TOURNAMENT } from '@/lib/registration/event-info'
import { api, ApiError, errorMessage, EVENT_SLUG, setCsrfToken, type PublicEvent, type SessionInfo } from '@/lib/registration/api'
import {
  ageRangeLabel, formatDate, genderLabel, periodLabel,
} from '@/lib/registration/format'
import DeadlineTimeline from '@/components/registration/DeadlineTimeline'
import RegisteredStats from '@/components/registration/RegisteredStats'
import { Badge, Btn, Eyebrow, Field, inputClass, LoadingScreen, Notice } from '@/components/registration/ui'
import { useLoginCaptcha } from '@/components/registration/Turnstile'

export default function RegistrationPageBody({ initialEvent = null }: { initialEvent?: PublicEvent | null }) {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const router = useRouter()

  // Data awal dari server (bila ada) supaya halaman langsung tampil tanpa layar "Memuat…".
  const [event, setEvent] = useState<PublicEvent | null>(initialEvent)
  const [loadError, setLoadError] = useState('')
  const [hasDojoSession, setHasDojoSession] = useState(false)
  const [openCategory, setOpenCategory] = useState<string | null>(initialEvent?.categories[0]?.id ?? null)

  const [dojoId, setDojoId] = useState('')
  const [code, setCode] = useState('')
  const [loginError, setLoginError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const captcha = useLoginCaptcha()

  useEffect(() => {
    // Selalu ambil ulang di browser: data server bisa berumur sampai 30 detik (status Early Bird/tutup).
    api<PublicEvent>(`/events/${EVENT_SLUG}`)
      .then((ev) => {
        setEvent(ev)
        setOpenCategory((cur) => cur ?? ev.categories[0]?.id ?? null)
      })
      // Bila data server sudah tampil, kegagalan refresh tidak perlu mengganti halaman dengan pesan error.
      .catch((err) => { if (!initialEvent) setLoadError(errorMessage(err)) })
    // Pelatih yang masih punya sesi cukup diberi tombol lanjut, tidak perlu login ulang.
    api<SessionInfo>('/auth/session')
      .then((s) => setHasDojoSession(s.role === 'DOJO'))
      .catch(() => undefined)
  }, [])

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    setLoginError('')
    setSubmitting(true)
    try {
      const s = await api<SessionInfo>('/auth/dojo/login', {
        method: 'POST',
        json: { event_slug: EVENT_SLUG, dojo_id: dojoId, access_code: code.trim(), ...captcha.payload },
      })
      setCsrfToken(s.csrf_token)
      router.push(`${REGISTRATION_PATH}/dojo`)
    } catch (err) {
      captcha.afterError(err)
      if (err instanceof ApiError && err.status === 401) {
        setLoginError(tr('Dojo atau kode akses salah.', 'Wrong dojo or access code.'))
      } else {
        setLoginError(errorMessage(err))
      }
      setSubmitting(false)
    }
  }

  if (loadError) {
    return (
      <section className="mx-auto max-w-3xl px-4 pb-24 pt-40 sm:px-6 lg:px-8">
        <Notice tone="error" title={tr('Data event gagal dimuat', 'Failed to load event')}>{loadError}</Notice>
      </section>
    )
  }
  if (!event) {
    return <div className="pt-32"><LoadingScreen label={tr('Memuat event…', 'Loading event…')} /></div>
  }

  const period = periodLabel(event.period, lang)

  return (
    <>
      {/* Header */}
      <section className="relative isolate">
        {/* Poster samar di belakang judul; memudar ke bawah (mask) supaya menyatu dengan latar halaman tanpa garis batas. */}
        <div
          aria-hidden
          // Mulai di bawah navbar (fixed, h-16 / lg:h-20) supaya bagian atas poster tidak tertutup.
          className="pointer-events-none absolute inset-x-0 bottom-0 top-16 -z-10 overflow-hidden lg:top-20 [mask-image:linear-gradient(to_bottom,black_45%,transparent)]"
        >
          <Image src="/images/samurai-dream-cup/poster-1.jpg" alt="" fill priority sizes="100vw" className="object-cover object-[center_35%] opacity-[0.18]" />
        </div>
      <div className="mx-auto max-w-7xl px-4 pb-12 pt-40 sm:px-6 lg:px-8">
        <Eyebrow>{tr('Pendaftaran Turnamen', 'Tournament Registration')}</Eyebrow>
        <h1 className="text-gold mb-6 max-w-4xl text-balance font-display text-5xl font-bold uppercase leading-none tracking-tight sm:text-6xl md:text-7xl">
          {event.name}
        </h1>
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={period.tone === 'open' ? 'crimson' : 'muted'}>{period.text}</Badge>
          <span className="text-sm text-muted-foreground">
            {tr('Hari pertandingan', 'Competition day')}: {formatDate(event.event_date, lang)}
          </span>
        </div>
      </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 pb-24 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-5">
          {/* Info event */}
          <div className="space-y-10 lg:col-span-3">
            {/* Garis waktu yang sama dengan dashboard dojo, supaya tenggat terbaca seragam. */}
            <DeadlineTimeline
              className="mt-0"
              registrationStart={event.registration_start}
              earlyBirdEnd={event.early_bird_end}
              registrationEnd={event.registration_end}
              weighInDate={TOURNAMENT.weighInDate}
              eventDate={event.event_date}
              serverTime={event.server_time}
            />

            {/* Tidak dirender sampai minimal 5 dojo atau 30 atlet terdaftar (diputuskan backend). */}
            <RegisteredStats />

            {/* Kelas */}
            <div>
              <h2 className="mb-2 font-display text-3xl font-bold uppercase">{tr('Kelas Pertandingan', 'Divisions')}</h2>
              <p className="mb-6 text-sm text-muted-foreground">
                {tr(
                  `Usia dihitung per ${formatDate(event.age_reference_date, lang)}. Kelas berat final mengikuti hasil timbang resmi.`,
                  `Age is calculated as of ${formatDate(event.age_reference_date, lang)}. Final weight class follows the official weigh-in.`,
                )}
              </p>
              <div className="space-y-3">
                {event.categories.map((cat) => {
                  const open = openCategory === cat.id
                  return (
                    <div key={cat.id} className="rounded-lg border bg-card">
                      <button
                        onClick={() => setOpenCategory(open ? null : cat.id)}
                        className="flex w-full items-center justify-between px-6 py-4 text-left"
                        aria-expanded={open}
                      >
                        <span className="font-display text-lg font-bold uppercase tracking-wide">
                          {cat.name} <span className="ml-2 text-sm font-normal text-muted-foreground">{cat.classes.length} {tr('kelas', 'classes')}</span>
                        </span>
                        <ChevronDown size={18} className={`text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
                      </button>
                      {open && (
                        <div className="overflow-x-auto border-t">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="text-left font-display text-xs uppercase tracking-wider text-muted-foreground">
                                <th className="px-6 py-3">{tr('Kode', 'Code')}</th>
                                <th className="px-6 py-3">Gender</th>
                                <th className="px-6 py-3">{tr('Usia', 'Age')}</th>
                                <th className="px-6 py-3">{tr('Kelas', 'Class')}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {cat.classes.map((k) => (
                                <tr key={k.id} className="border-t">
                                  <td className="px-6 py-2.5 font-semibold">{k.code}</td>
                                  <td className="px-6 py-2.5 text-muted-foreground">{genderLabel(k.gender, lang)}</td>
                                  <td className="px-6 py-2.5 text-muted-foreground">{ageRangeLabel(k.min_age, k.max_age, lang)}</td>
                                  <td className="px-6 py-2.5">{k.name === 'Open' || !/^[-+]\d/.test(k.name) ? k.name : `${k.name} kg`}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Login dojo */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5 }}
            className="lg:col-span-2"
          >
            <div className="rounded-lg border bg-card p-8 lg:sticky lg:top-28">
              <KeyRound size={22} className="mb-4 text-crimson" />
              <h2 className="mb-2 font-display text-2xl font-bold uppercase">{tr('Login Pelatih Dojo', 'Dojo Coach Login')}</h2>
              <p className="mb-6 text-sm text-muted-foreground">
                {tr(
                  'Pendaftaran atlet dilakukan oleh pelatih. Kode akses dojo diberikan oleh panitia.',
                  'Athletes are registered by their coach. Dojo access codes are issued by the organisers.',
                )}
              </p>

              {hasDojoSession && (
                <Link
                  href={`${REGISTRATION_PATH}/dojo`}
                  className="mb-6 block rounded-md border border-crimson/40 px-5 py-3 text-center font-display text-sm font-semibold uppercase tracking-wider text-crimson transition-colors hover:bg-crimson/10"
                >
                  {tr('Lanjut ke dashboard dojo', 'Continue to dojo dashboard')}
                </Link>
              )}

              {event.dojos.length === 0 ? (
                <Notice>{tr('Belum ada dojo terdaftar untuk event ini.', 'No dojos registered for this event yet.')}</Notice>
              ) : (
                <form onSubmit={handleLogin} className="space-y-5">
                  <Field label="Dojo" htmlFor="dojo" required>
                    <select id="dojo" required value={dojoId} onChange={(e) => setDojoId(e.target.value)} className={inputClass}>
                      <option value="">{tr('— Pilih dojo —', '— Select dojo —')}</option>
                      {event.dojos.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}{d.city && d.city.trim() !== '-' ? ` · ${d.city}` : ''}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={tr('Kode akses', 'Access code')} htmlFor="code" required>
                    <input
                      id="code"
                      type="password"
                      required
                      autoComplete="off"
                      maxLength={64}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      className={inputClass}
                    />
                  </Field>
                  {loginError && <Notice tone="error">{loginError}</Notice>}
                  {captcha.widget(lang)}
                  <Btn type="submit" loading={submitting} disabled={captcha.waiting} className="w-full">
                    {tr('Masuk', 'Sign in')}
                  </Btn>
                </form>
              )}
            </div>
          </motion.div>
        </div>
      </section>
    </>
  )
}
