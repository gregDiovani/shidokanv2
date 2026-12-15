'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Printer } from 'lucide-react'
import { useLanguage } from '@/lib/i18n'
import { REGISTRATION_PATH, TOURNAMENT } from '@/lib/registration/event-info'
import { api, errorMessage, setCsrfToken, type Roster, type SessionInfo } from '@/lib/registration/api'
import { ageOn, formatDate, formatDeadline, genderLabel, weightLabel } from '@/lib/registration/format'
import { Btn, LoadingScreen, Notice } from '@/components/registration/ui'

/** Nilai kontak yang belum diisi tersimpan sebagai "-"; jangan dicetak. */
const filled = (v: string | null | undefined) => !!v && v.trim() !== '' && v.trim() !== '-'

export default function PrintRosterBody() {
  const { lang } = useLanguage()
  const tr = (id: string, en: string) => (lang === 'id' ? id : en)
  const router = useRouter()
  const [roster, setRoster] = useState<Roster | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    ;(async () => {
      try {
        const s = await api<SessionInfo>('/auth/session')
        if (s.role !== 'DOJO') return router.replace(REGISTRATION_PATH)
        setCsrfToken(s.csrf_token)
      } catch {
        return router.replace(REGISTRATION_PATH)
      }
      try {
        setRoster(await api<Roster>('/dojo/dashboard'))
      } catch (err) {
        setError(errorMessage(err))
      }
    })()
  }, [router])

  // Judul dokumen dipakai browser sebagai nama file saat "Simpan sebagai PDF".
  // Diberi tanggal & jam (WIB) supaya PDF lama dan baru tidak tertukar setelah ada perubahan data.
  useEffect(() => {
    if (!roster) return
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Jakarta',
      }).formatToParts(new Date(roster.event.server_time)).map((x) => [x.type, x.value]),
    )
    document.title = `Daftar Peserta - ${roster.dojo.name} - ${p.year}-${p.month}-${p.day} ${p.hour}.${p.minute}`
  }, [roster])

  if (error) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-24">
        <Notice tone="error" title={tr('Gagal memuat data', 'Failed to load data')}>{error}</Notice>
      </section>
    )
  }
  if (!roster) return <div className="pt-32"><LoadingScreen label={tr('Memuat daftar peserta…', 'Loading participants…')} /></div>

  // Urut abjad supaya mudah dicocokkan saat registrasi ulang dan timbang.
  const athletes = [...roster.athletes].sort((a, b) => a.full_name.localeCompare(b.full_name, 'id'))
  const contact = [
    filled(roster.dojo.coach_name) && `${tr('Pelatih', 'Coach')}: ${roster.dojo.coach_name}`,
    filled(roster.dojo.phone) && roster.dojo.phone,
    filled(roster.dojo.city) && roster.dojo.city,
  ].filter(Boolean).join(' · ')
  // Waktu server saat data diambil: inilah "data per" yang sebenarnya, bukan jam laptop pelatih.
  const dataAt = formatDeadline(roster.event.server_time, lang)
  const isOpen = roster.event.period.open

  return (
    <div className="min-h-screen px-4 py-8 print:p-0">
      {/* Bilah alat: hanya di layar, tidak ikut tercetak. */}
      <div className="mx-auto mb-6 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={`${REGISTRATION_PATH}/dojo`}
          className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft size={16} /> {tr('Kembali ke dashboard', 'Back to dashboard')}
        </Link>
        <div className="flex flex-col items-end gap-1">
          <Btn onClick={() => window.print()}>
            <Printer size={16} /> {tr('Cetak / Simpan PDF', 'Print / Save PDF')}
          </Btn>
          <p className="text-xs text-muted-foreground">
            {tr('Untuk PDF, pilih "Simpan sebagai PDF" pada pilihan printer.', 'For a PDF, choose "Save as PDF" as the printer.')}
          </p>
        </div>
      </div>

      {/* Kertas A4: putih di layar dan saat dicetak. */}
      <article className="mx-auto max-w-[210mm] bg-white p-8 font-sans text-[12px] leading-snug text-black shadow-2xl sm:p-10 print:max-w-none print:p-0 print:shadow-none">
        <header className="flex items-start justify-between gap-6 border-b-2 border-black pb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-neutral-500">{roster.event.name}</p>
            <h1 className="mt-1 font-display text-2xl font-bold uppercase">{tr('Daftar Peserta', 'Participant List')}</h1>
            <p className="mt-1 text-base font-semibold">{roster.dojo.name}</p>
            {contact && <p className="text-neutral-600">{contact}</p>}
          </div>
          <div className="shrink-0 text-right text-[11px] text-neutral-600">
            {/* Status jelas di kertas: selama pendaftaran buka, daftar ini bisa berubah. */}
            <p
              className={
                isOpen
                  ? 'inline-block border border-black px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black'
                  : 'inline-block bg-black px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white'
              }
            >
              {isOpen ? tr('Sementara', 'Provisional') : 'Final'}
            </p>
            <p className="mt-1.5">{tr('Kode dojo', 'Dojo code')}: <span className="font-semibold text-black">{roster.dojo.dojo_code}</span></p>
            <p>{tr('Data per', 'Data as of')}: <span className="font-semibold text-black">{dataAt}</span></p>
          </div>
        </header>

        <dl className="mt-4 grid grid-cols-2 gap-4 text-[11px]">
          <div>
            <dt className="text-neutral-500">{tr('Pertandingan', 'Tournament')}</dt>
            <dd className="font-semibold">{formatDate(roster.event.event_date, lang)}</dd>
          </div>
          <div>
            <dt className="text-neutral-500">{tr('Tempat', 'Venue')}</dt>
            <dd className="font-semibold">{TOURNAMENT.venue}</dd>
          </div>
        </dl>

        <table className="mt-6 w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-black text-[10px] uppercase tracking-wider text-neutral-600">
              <th className="py-2 pr-2 font-semibold">No</th>
              <th className="py-2 pr-2 font-semibold">{tr('Nama', 'Name')}</th>
              <th className="py-2 pr-2 font-semibold">{tr('JK', 'Sex')}</th>
              <th className="py-2 pr-2 text-right font-semibold">{tr('Usia', 'Age')}</th>
              <th className="py-2 pr-2 text-right font-semibold">{tr('Berat', 'Weight')}</th>
              <th className="py-2 pr-2 font-semibold">{tr('Kaos', 'Shirt')}</th>
              <th className="py-2 font-semibold">{tr('Disiplin & kelas', 'Discipline & class')}</th>
            </tr>
          </thead>
          <tbody>
            {athletes.length === 0 && (
              <tr>
                <td colSpan={7} className="py-6 text-center text-neutral-500">{tr('Belum ada atlet terdaftar.', 'No athletes registered yet.')}</td>
              </tr>
            )}
            {athletes.map((a, i) => {
              const age = ageOn(a.birth_date, roster.event.age_reference_date)
              return (
                // Satu atlet tidak terbelah di dua halaman.
                <tr key={a.id} className="break-inside-avoid border-b border-neutral-300 align-top">
                  <td className="py-2 pr-2 tabular-nums text-neutral-500">{i + 1}</td>
                  <td className="py-2 pr-2 font-semibold uppercase">{a.full_name}</td>
                  <td className="py-2 pr-2">{genderLabel(a.gender, lang)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{age ?? '—'}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{a.weight} kg</td>
                  <td className="py-2 pr-2">{a.tshirt_size ?? '—'}</td>
                  <td className="py-2">
                    {a.categories.map((c) => (
                      <div key={c.id}>{c.category_name} {weightLabel(c.class_name)}</div>
                    ))}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {/* Dokumen ini hanya daftar peserta; biaya sengaja tidak dicetak (ada di dashboard). */}
        <p className="mt-4 text-right text-[11px] font-semibold">
          {tr('Jumlah peserta', 'Participants')}: {roster.totals.athletes} {tr('atlet', 'athletes')}
        </p>

        <section className="mt-8 break-inside-avoid border-t border-neutral-300 pt-3 text-[10px] text-neutral-600">
          <p className="font-semibold uppercase tracking-wider text-neutral-500">{tr('Catatan', 'Notes')}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            <li>
              {isOpen
                ? tr(
                    `Data per ${dataAt}. Pendaftaran masih dibuka, sehingga daftar ini dapat berubah. Untuk data terbaru, cetak ulang dari dashboard.`,
                    `Data as of ${dataAt}. Registration is still open, so this list may change. Print again from the dashboard for the latest data.`,
                  )
                : tr(
                    `Data per ${dataAt}, setelah pendaftaran ditutup.`,
                    `Data as of ${dataAt}, after registration closed.`,
                  )}
            </li>
            <li>{tr(`Usia dihitung per ${formatDate(roster.event.age_reference_date, lang)}.`, `Age as of ${formatDate(roster.event.age_reference_date, lang)}.`)}</li>
            <li>{tr('Kelas berat final mengikuti hasil timbang resmi.', 'The final weight class follows the official weigh-in.')}</li>
            <li>{tr('Dokumen asli atlet dibawa saat registrasi ulang.', 'Bring the athletes’ original documents to re-registration.')}</li>          </ul>
        </section>
      </article>
    </div>
  )
}
