/**
 * Ringkasan peserta untuk halaman publik (pendaftaran & beranda).
 * Hanya angka dan nama dojo: nama atlet tidak pernah dikirim karena banyak peserta di bawah umur.
 */

// Di bawah ambang ini angka justru terkesan sepi, jadi bagian "Peserta Terdaftar" disembunyikan.
// Cukup salah satu terpenuhi.
export const STATS_MIN_DOJOS = 5;
export const STATS_MIN_ATHLETES = 30;

export interface DojoCount { name: string; city: string | null; athletes: number }
export interface DisciplineCount { code: string; name: string; athletes: number }

export type EventStats =
  | { visible: false; updated_at: Date }
  | {
      visible: true;
      dojo_count: number;
      athlete_count: number;
      disciplines: DisciplineCount[];
      dojos: DojoCount[];
      updated_at: Date;
    };

/** Kota yang belum diisi panitia tersimpan sebagai "-"; tidak ditampilkan. */
const cleanCity = (c: string | null) => (c && c.trim() !== "" && c.trim() !== "-" ? c.trim() : null);

export function summarizeStats(
  dojos: DojoCount[],
  disciplines: DisciplineCount[],
  at: Date,
  min = { dojos: STATS_MIN_DOJOS, athletes: STATS_MIN_ATHLETES },
): EventStats {
  const withAthletes = dojos.filter((d) => d.athletes > 0);
  const athleteCount = withAthletes.reduce((sum, d) => sum + d.athletes, 0);
  // Di bawah ambang, angka sama sekali tidak dikirim (bukan hanya disembunyikan di frontend).
  if (withAthletes.length < min.dojos && athleteCount < min.athletes) return { visible: false, updated_at: at };
  return {
    visible: true,
    dojo_count: withAthletes.length,
    athlete_count: athleteCount,
    disciplines,
    dojos: withAthletes.map((d) => ({ ...d, city: cleanCity(d.city) })),
    updated_at: at,
  };
}
