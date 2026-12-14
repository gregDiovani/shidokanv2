# Theme & CSS

Panduan theme untuk website Shidokan (Next.js 16 + Tailwind CSS v4 + shadcn).

Semua theme diatur di **satu file**: [`app/globals.css`](app/globals.css). Tailwind v4 tidak memakai `tailwind.config.js`, jadi token didefinisikan langsung di CSS.

---

## 1. Cara kerja

Ada dua lapis:

| Lapis | Lokasi | Isi |
|---|---|---|
| Nilai | `:root` | Warna dan ukuran yang sebenarnya (`--crimson: #DC2626`) |
| Nama class | `@theme inline` | Mendaftarkan variable ke Tailwind (`--color-crimson` → `bg-crimson`, `text-crimson`, …) |

```css
/* app/globals.css */
@theme inline {
  --color-crimson: var(--crimson);
}

:root {
  --crimson: #DC2626;
}
```

Untuk mengganti warna di seluruh situs, ubah nilai di `:root`. Untuk menambah warna baru, tambahkan di **kedua** tempat (lihat bagian 4).

---

## 2. Daftar token

### Warna

| Class Tailwind | Variable | Nilai | Dipakai untuk |
|---|---|---|---|
| `bg-background` | `--background` | `#0A0A0A` | Latar halaman |
| `text-foreground` | `--foreground` | `#F2F2F2` | Teks utama |
| `bg-card` | `--card` | `#111111` | Kartu, panel |
| `text-card-foreground` | `--card-foreground` | `#F2F2F2` | Teks di dalam kartu |
| `bg-muted` | `--muted` | `#1A1A1A` | Input, latar sekunder |
| `text-muted-foreground` | `--muted-foreground` | `#888888` | Keterangan, teks sekunder |
| `border-border` | `--border` | `rgba(255,255,255,0.08)` | Garis/border (default semua elemen) |
| `bg-crimson` / `text-crimson` | `--crimson` | `#DC2626` | Aksen utama, tombol |
| `bg-crimson-dark` | `--crimson-dark` | `#B91C1C` | Hover tombol |
| `ring-ring` | `--ring` | `#DC2626` | Focus ring |

Opacity bisa ditambahkan langsung: `bg-crimson/10`, `border-crimson/40`.

### Font

| Class | Font | Dipakai untuk |
|---|---|---|
| `font-sans` (default `body`) | Inter | Teks isi |
| `font-display` (default `h1`–`h6`) | Oswald | Judul, label, tombol |

### Radius

| Class | Nilai |
|---|---|
| `rounded-sm` | `--radius × 0.6` |
| `rounded-md` | `--radius × 0.8` |
| `rounded-lg` | `--radius` (`0.375rem`) |

### Utility custom

| Class | Fungsi |
|---|---|
| `.grain` | Overlay tekstur noise di seluruh layar (pasang di `body`) |
| `.red-line` | Garis aksen merah 3rem × 3px |
| `.animate-marquee` | Teks berjalan horizontal 30 detik, loop |

---

## 3. Contoh pemakaian di komponen

### Tombol

```tsx
<a className="rounded-md bg-crimson px-6 py-3 font-display font-semibold uppercase tracking-wider hover:bg-crimson-dark">
  Mulai Latihan
</a>

<a className="rounded-md border border-crimson/40 px-6 py-3 font-display font-semibold uppercase tracking-wider text-crimson hover:bg-crimson/10">
  Lihat Jadwal
</a>
```

### Eyebrow + judul section

```tsx
<div className="mb-4 flex items-center gap-3">
  <span className="block h-px w-8 bg-crimson" />
  <span className="font-display text-sm font-semibold uppercase tracking-[0.2em] text-crimson">
    Program
  </span>
</div>
<h2 className="font-display text-4xl font-bold uppercase leading-[1.05]">Judul Section</h2>
<p className="mt-2 text-muted-foreground">Keterangan singkat.</p>
```

### Kartu

```tsx
<article className="group rounded-lg border bg-card p-6 transition hover:border-crimson/50">
  <span className="text-xs font-semibold uppercase tracking-widest text-crimson">Program</span>
  <h3 className="mt-2 text-2xl font-bold uppercase">Anak-anak</h3>
  <p className="mt-2 text-sm text-muted-foreground">Usia 6–12 tahun.</p>
  <span className="mt-3 inline-block rounded-sm bg-crimson/10 px-2 py-0.5 text-xs font-semibold text-crimson">
    Baru
  </span>
</article>
```

### Input

```tsx
<input
  placeholder="Nama"
  className="rounded-md border bg-muted px-4 py-2.5 outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
/>
```

### Marquee

```tsx
<div className="overflow-hidden border-y bg-card py-4">
  {/* isi digandakan dua kali supaya loop translateX(-50%) mulus */}
  <div className="animate-marquee flex w-max gap-12 whitespace-nowrap font-display text-2xl uppercase text-muted-foreground">
    <span>Kyokushin</span><span>Kumite</span><span>Kata</span>
    <span>Kyokushin</span><span>Kumite</span><span>Kata</span>
  </div>
</div>
```

---

## 4. Menambah token baru

Contoh: warna emas untuk sabuk.

```css
/* app/globals.css */
@theme inline {
  /* ...token lain... */
  --color-gold: var(--gold);
}

:root {
  /* ...token lain... */
  --gold: #D4A017;
}
```

Setelah disimpan, `bg-gold`, `text-gold`, `border-gold`, dan `bg-gold/20` langsung bisa dipakai tanpa restart config.

Menambah utility custom, ikuti pola `.red-line` dan pakai `var(--…)`, bukan hex:

```css
.gold-line {
  width: 3rem;
  height: 3px;
  background-color: var(--gold);
  display: block;
}
```

---

## 5. Aturan

- **Pakai class token, bukan hex.** Tulis `text-crimson`, bukan `text-[#DC2626]`. Hex langsung tidak ikut berubah saat `:root` diganti.
- Judul dan label pakai `font-display` + `uppercase`; teks isi pakai default (`font-sans`).
- Border tidak perlu diberi warna, karena `* { @apply border-border }` sudah jadi default. Cukup tulis `border`.
- Warna baru → tambahkan sebagai token (bagian 4), jangan hex sekali pakai.

### Catatan kondisi saat ini

Banyak komponen masih memakai hex langsung, misalnya `text-[#888888]` (±104×), `text-[#DC2626]` (±92×), `bg-[#DC2626]` (±51×), dan `body` di `globals.css`. Beberapa warna juga belum punya token: `#666666`, `#555555`, `#0D0D0D`, `#F87171`. Bagian-bagian itu belum ikut berubah kalau `:root` diganti, sampai dimigrasi ke class token.

| Hex sekarang | Ganti dengan |
|---|---|
| `[#DC2626]` | `crimson` |
| `[#B91C1C]` | `crimson-dark` |
| `[#F2F2F2]` | `foreground` |
| `[#888888]` | `muted-foreground` |
| `[#0A0A0A]` | `background` |
| `[#111111]` | `card` |
| `[#1A1A1A]` | `muted` |
