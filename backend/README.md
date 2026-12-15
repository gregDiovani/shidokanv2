# Backend Pendaftaran — Menjalankan di Local

Panduan menyalakan backend pendaftaran Samurai Dream Cup II di laptop (Windows, PowerShell).

Backend ini adalah API (Fastify) yang dipakai halaman `/samurai-dream-cup-ii-2027` dan `/panitia` di frontend.

Backend butuh 2 layanan lain:

| Layanan | Untuk apa | Port |
|---|---|---|
| **PostgreSQL** | Menyimpan data event, dojo, atlet, bukti transfer | 5432 |
| **Redis** | Menyimpan sesi login dan batas percobaan login | 6379 |

Backend sendiri berjalan di port **4000**.

---

## 1. Persiapan (sekali saja)

### a. Node.js

Butuh Node.js versi 20 atau lebih baru. Cek dengan:

```powershell
node --version
```

### b. PostgreSQL dan Redis

**Pilihan A: Docker Desktop (disarankan)**

Install [Docker Desktop](https://www.docker.com/products/docker-desktop/), buka aplikasinya, lalu jalankan:

```powershell
docker run -d --name shidokan-pg -e POSTGRES_USER=shidokan -e POSTGRES_PASSWORD=devpass -e POSTGRES_DB=shidokan_dev -p 5432:5432 postgres:17
docker run -d --name shidokan-redis -p 6379:6379 redis:7
```

Perintah di atas membuat dua container:

- `shidokan-pg`: database `shidokan_dev`, user `shidokan`, password `devpass`
- `shidokan-redis`: Redis

**Pilihan B: tanpa Docker**

1. Install PostgreSQL untuk Windows dari https://www.postgresql.org/download/windows/
2. Buka **SQL Shell (psql)**, login sebagai `postgres`, lalu jalankan:
   ```sql
   CREATE USER shidokan WITH PASSWORD 'devpass';
   CREATE DATABASE shidokan_dev OWNER shidokan;
   ```
3. Install **Memurai** (Redis untuk Windows) dari https://www.memurai.com/. Setelah terpasang, Memurai langsung jalan di port 6379.

### c. File `.env`

```powershell
cd C:\Users\ACER\Documents\Shidokan\backend
copy .env.example .env
```

Buka `backend\.env`, lalu ubah baris `DATABASE_URL` sesuai password database:

```env
DATABASE_URL=postgres://shidokan:devpass@127.0.0.1:5432/shidokan_dev
```

Baris lain biarkan seperti contoh. File `.env` **jangan di-commit** (sudah ada di `.gitignore`).

### d. Install library

```powershell
npm install
```

### e. Isi database (sekali saja)

Jalankan berurutan:

```powershell
npm run dev:migrate
npm run dev:seed-master -- --registration-start=2026-12-01T00:00:00Z
npm run dev:seed-dojos
npm run dev:seed-demo
```

| Perintah | Hasil |
|---|---|
| `dev:migrate` | Membuat semua tabel |
| `dev:seed-master` | Membuat event, kelas pertandingan, harga, info rekening. Untuk uji deadline: `-- --early-bird-end=+3m --registration-end=+6m`, kembalikan dengan `-- --restore-deadlines` |
| `dev:seed-dojos` | Membuat 19 dojo resmi dengan kode akses `DEMO-D01` sampai `DEMO-D19` |
| `dev:seed-demo` | Menambah 3 atlet contoh di dojo D01 dan D02 |

- `--registration-start` dibuat di masa lalu supaya pendaftaran di local langsung terbuka.
- Semua perintah ini aman dijalankan ulang dan tidak membuat data ganda.

Terakhir, buat akun panitia:

```powershell
$env:ADMIN_USERNAME="admin"; $env:ADMIN_NAME="Admin Lokal"; $env:ADMIN_PASSWORD="passwordlokal123"; $env:ADMIN_ROLE="2"; npm run dev:admin
```

- Password minimal 12 karakter.
- `ADMIN_ROLE=2` artinya superadmin: bisa menambah dojo dan reset kode akses. `1` = admin biasa, hanya bisa melihat data.

---

## 2. Menjalankan backend (setiap kali mau kerja)

```powershell
docker start shidokan-pg shidokan-redis
cd C:\Users\ACER\Documents\Shidokan\backend
npm run dev
```

Baris `docker start` hanya perlu kalau memakai Docker. Docker Desktop juga harus sudah terbuka.

`npm run dev` otomatis restart setiap kali file di `src/` diubah. Untuk berhenti, tekan `Ctrl + C`.

### Cek backend sudah jalan

Buka di browser: http://127.0.0.1:4000/health

Hasil yang benar:

```json
{"status":"ok","app_env":"local","database":"shidokan_dev","db":"ok","redis":"ok"}
```

Kalau `db` atau `redis` bernilai `"error"`, layanan itu belum menyala.

Cek data event: http://127.0.0.1:4000/events/samurai-dream-cup-ii-2027

---

## 3. Mencoba bersama frontend

Biarkan backend tetap jalan. Buka terminal **baru** di root repo:

```powershell
cd C:\Users\ACER\Documents\Shidokan
pnpm dev
```

Kalau `pnpm` belum terpasang, jalankan sekali `npm install -g pnpm@9.15.0`, atau pakai `npx next dev`.

| Peran | Buka | Login |
|---|---|---|
| Pelatih dojo | http://localhost:3000/samurai-dream-cup-ii-2027 | Dojo **Lion Surabaya**, kode `DEMO-D02` |
| Panitia | http://localhost:3000/panitia/login | `admin` / `passwordlokal123` |

Frontend memanggil backend lewat `http://localhost:3000/api/...`. Next.js meneruskannya ke port 4000, jadi backend harus jalan duluan.

---

## 4. Perintah lain

| Perintah | Fungsi |
|---|---|
| `npm test` | Menjalankan semua test. Memakai PostgreSQL embedded, jadi tidak perlu database/Redis menyala. |
| `npx tsc --noEmit` | Cek error TypeScript tanpa build |
| `npm run build` | Compile ke folder `dist/` (dipakai di server) |

### Mencoba backup production di laptop

Script [deploy/local/restore-local.ps1](../deploy/local/restore-local.ps1) mengambil dump terbaru dari VPS, lalu me-restore-nya ke database **terpisah** `shidokan_prodcopy` di container Docker lokal. Database `shidokan_dev` tidak tertimpa, dan server tidak disentuh.

Jalankan dari root repo:

```powershell
# Ambil dump terbaru dari VPS (butuh akses SSH ke VPS)
powershell -ExecutionPolicy Bypass -File .\deploy\local\restore-local.ps1 -Server user@ip-vps

# Atau pakai file .dump yang sudah ada di laptop
powershell -ExecutionPolicy Bypass -File .\deploy\local\restore-local.ps1 -DumpFile C:\temp\shidokan_prod_20261215-020000.dump
```

Setelah selesai, ganti `DATABASE_URL` di `backend\.env` ke `.../shidokan_prodcopy`, lalu `npm run dev`.

- Kalau `shidokan_prodcopy` sudah ada, script meminta konfirmasi `YA` sebelum menghapus dan membuatnya ulang. Tambahkan `-Force` untuk melewati pertanyaan itu.
- File dump yang diunduh otomatis dihapus dari laptop setelah restore. Tambahkan `-KeepDump` kalau ingin menyimpannya.
- **Data ini berisi data pribadi** (nomor HP pelatih, data atlet, bukti transfer, kode akses dojo). Kembalikan `.env` ke `shidokan_dev` setelah selesai, dan hapus databasenya bila tidak dipakai lagi:
  ```powershell
  docker exec shidokan-pg psql -U shidokan -d postgres -c "DROP DATABASE shidokan_prodcopy WITH (FORCE)"
  ```
- Restore darurat ke production memakai script lain, yaitu `deploy/vps/restore-prod.sh` di VPS (lihat README root).

### Mengulang database dari nol

Kalau data sudah berantakan dan ingin mulai bersih (khusus Docker):

```powershell
docker rm -f shidokan-pg
docker run -d --name shidokan-pg -e POSTGRES_USER=shidokan -e POSTGRES_PASSWORD=devpass -e POSTGRES_DB=shidokan_dev -p 5432:5432 postgres:17
```

Setelah itu ulangi langkah **1e**.

### Database lama dengan tanggal event salah

Kalau database dibuat sebelum tanggal event diganti ke 24 Januari 2027, jalankan SQL ini sekali:

```sql
UPDATE events SET event_date = '2027-01-24' WHERE slug = 'samurai-dream-cup-ii-2027';
```

Dengan Docker, caranya:

```powershell
docker exec -it shidokan-pg psql -U shidokan -d shidokan_dev -c "UPDATE events SET event_date = '2027-01-24' WHERE slug = 'samurai-dream-cup-ii-2027';"
```

---

## 5. Masalah yang sering muncul

| Pesan / gejala | Penyebab | Solusi |
|---|---|---|
| `DATABASE_URL wajib diisi` | File `.env` belum ada | Ulangi langkah **1c** |
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL belum jalan | `docker start shidokan-pg` |
| `ECONNREFUSED 127.0.0.1:6379` / `redis: "error"` | Redis belum jalan | `docker start shidokan-redis` |
| `password authentication failed` | Password di `DATABASE_URL` salah | Samakan dengan password saat membuat database |
| `TZ harus UTC` | Ada variabel `TZ` di environment Windows | Hapus variabel `TZ`, atau isi `UTC` |
| `EADDRINUSE :4000` | Port 4000 dipakai proses lain | Tutup terminal backend lain, atau cek dengan `netstat -ano \| findstr :4000` |
| `Event belum ada, jalankan seed master dulu` | Urutan seed salah | Jalankan `dev:seed-master` dulu |
| Login: "Origin tidak valid" | `APP_ORIGINS` beda dengan alamat frontend | Di `.env` isi `APP_ORIGINS=http://localhost:3000` |
| Login: "Terlalu banyak percobaan" | Lebih dari 10 kali gagal dalam 15 menit | Tunggu 15 menit, atau `docker restart shidokan-redis` |
| Frontend: "Data event gagal dimuat" | Backend mati atau seed belum jalan | Cek http://127.0.0.1:4000/health |

---

## Struktur folder singkat

```
backend/
├── migrations/001_init.sql     # skema tabel
├── src/
│   ├── server.ts               # titik masuk
│   ├── app.ts                  # daftar route + error handler
│   ├── config/                 # env, koneksi database & Redis
│   ├── db/
│   │   ├── master-data.ts      # event, kelas, harga, rekening
│   │   └── dojo-data.ts        # 19 dojo resmi (Technical Handbook)
│   ├── modules/
│   │   ├── public/             # GET /events/:slug (tanpa login)
│   │   ├── auth/               # login dojo/admin, sesi, CSRF
│   │   ├── dojo/               # atlet & bukti transfer (pelatih)
│   │   └── admin/              # rekap, Excel, kelola dojo (panitia)
│   └── scripts/                # migrate, seed, create-admin
└── tests/                      # unit + integration test
```

Panduan staging/production ada di [README.md root](../README.md#staging).
