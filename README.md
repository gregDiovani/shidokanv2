# Shidokan Indonesia

Repo ini berisi dua aplikasi:

| Folder | Isi | Teknologi | Port default |
|---|---|---|---|
| `/` (root) | Website + portal pendaftaran turnamen (frontend) | Next.js 16, Tailwind v4 | 3000 (dev), 3002 (`pnpm start`) |
| `backend/` | API pendaftaran Samurai Dream Cup II | Fastify, PostgreSQL, Redis | 4000 |

Keduanya project terpisah dengan `package.json` dan `node_modules` masing-masing:

- Frontend memakai **pnpm**.
- Backend memakai **npm**.

Panduan warna dan komponen ada di [THEME.md](THEME.md).

---

## Halaman pendaftaran

| URL | Untuk siapa | Isi |
|---|---|---|
| `/samurai-dream-cup-ii-2027` | Publik | Info event, kelas, biaya, login pelatih dojo, link ke juklak |
| `/samurai-dream-cup-ii-2027/juklak` | Publik | Ringkasan kategori/kelas, biaya, rekening (dari DB) + unduh Technical Handbook (PDF) |
| `/samurai-dream-cup-ii-2027/dojo` | Pelatih dojo | Tambah/ubah/hapus atlet, ubah kontak dojo, upload bukti transfer |
| `/panitia/login`, `/panitia` | Panitia | Rekap semua dojo, filter, unduh Excel, tambah dojo, unggah Technical Handbook (PDF) |
| `/panitia/dojo/[id]` | Panitia | Detail atlet dan bukti transfer satu dojo, ubah kontak, reset kode akses |

Isi juklak (kategori, kelas, biaya) diambil dari database event, jadi otomatis ikut berubah saat master data diperbarui. File Technical Handbook (PDF) diunggah panitia lewat halaman `/panitia` (disimpan di tabel `event_documents`), lalu bisa diunduh publik di `/samurai-dream-cup-ii-2027/juklak`.

Frontend memanggil backend lewat path **`/api/...`**:

- Di local, Next.js meneruskan `/api/*` ke `BACKEND_URL`. Pengaturannya ada di [next.config.mjs](next.config.mjs).
- Di server, sebaiknya Nginx yang meneruskan `/api/` ke backend (lihat bagian Staging).

---

## Data awal (seed)

| Script | Isi | Local | Staging | Production |
|---|---|---|---|---|
| `migrate` | Membuat tabel + patch kolom tambahan (idempoten) | ✓ | ✓ | ✓ |
| `seed-master` | Event, kelas pertandingan, harga, rekening ([master-data.ts](backend/src/db/master-data.ts)) | ✓ | ✓ | ✓ |
| `seed-dojos` | 19 dojo resmi dari Technical Handbook + pendaftaran ke event ([dojo-data.ts](backend/src/db/dojo-data.ts)) | ✓ | ✓ | ✓ |
| `seed-demo` | 3 atlet dummy di dojo D01 dan D02 | ✓ | ✓ | ✗ ditolak |
| `admin` / `admin:create` | Akun panitia | ✓ | ✓ | ✓ |

Urutan menjalankan: **migrate → seed-master → seed-dojos → (seed-demo) → admin**.

Semua seed aman dijalankan ulang dan tidak membuat data ganda. `migrate` juga aman diulang: selain membuat tabel di database baru, ia menerapkan patch kolom tambahan (mis. kolom `email` pada tabel dojo) dengan `ADD COLUMN IF NOT EXISTS`. **Di server yang databasenya sudah ada, jalankan ulang `migrate` setelah update agar kolom baru ikut dibuat.**

**Kode akses dojo:**

- Di local, kodenya mudah diingat: `DEMO-D01`, `DEMO-D02`, dan seterusnya.
- Di staging/production, kodenya acak dan **hanya ditulis ke file** (`--out=`), tidak ke layar atau log. Bagikan ke pelatih lewat jalur pribadi, lalu hapus file tersebut.
- Dojo yang sudah terdaftar tidak dibuatkan kode baru. Untuk mengganti kode, pakai tombol **Reset kode** di `/panitia/dojo/[id]`.

**Kontak dojo** (nama instruktur/kepala dojo, kota, no. WhatsApp, email) tidak ada di handbook, jadi awalnya kosong. Bisa diisi dua cara:

- **Dari aplikasi:** pelatih lewat tombol **Ubah kontak** di dashboard dojo, atau panitia lewat **Ubah kontak** di `/panitia/dojo/[id]`.
- **Massal lewat CSV** (kota, nama, no. HP; simpan di luar repo karena berisi data pribadi):

```csv
dojo_code,city,coach_name,phone
D01,Sidoarjo,Nama Pelatih,08xxxxxxxxxx
```

Lalu jalankan `seed-dojos` dengan `--contacts=path/ke/file.csv`.

**Menambah dojo setelah handbook diperbarui** (batas 15 Januari 2027): tambahkan baris di `OFFICIAL_DOJOS` pada [dojo-data.ts](backend/src/db/dojo-data.ts), lalu jalankan ulang `seed-dojos`.

---

## Menjalankan di local

> Panduan backend yang lebih lengkap (tanpa Docker, reset database, struktur folder, troubleshooting) ada di [backend/README.md](backend/README.md).

### 1. Yang perlu ada di laptop

- Node.js 20 atau lebih baru, dan pnpm (`corepack enable`)
- PostgreSQL dan Redis. Cara paling mudah memakai Docker Desktop:

```powershell
docker run -d --name shidokan-pg -e POSTGRES_USER=shidokan -e POSTGRES_PASSWORD=devpass -e POSTGRES_DB=shidokan_dev -p 5432:5432 postgres:17
docker run -d --name shidokan-redis -p 6379:6379 redis:7
```

Kalau tidak memakai Docker, install PostgreSQL untuk Windows dan Memurai (Redis untuk Windows). Lalu buat user `shidokan` dan database `shidokan_dev`.

Setelah laptop restart, nyalakan lagi container-nya dengan `docker start shidokan-pg shidokan-redis`.

### 2. Backend

```powershell
cd backend
copy .env.example .env
```

Buka `backend/.env`, lalu ganti `CHANGE_ME` di `DATABASE_URL` dengan password database. Contoh di atas memakai `devpass`. Setelah itu:

```powershell
npm install
npm run dev:migrate
npm run dev:seed-master -- --registration-start=2026-12-01T00:00:00Z
npm run dev:seed-dojos
npm run dev:seed-demo
$env:ADMIN_USERNAME="admin"; $env:ADMIN_NAME="Admin Lokal"; $env:ADMIN_PASSWORD="passwordlokal123"; $env:ADMIN_ROLE="2"; npm run dev:admin
npm run dev
```

Tanggal `--registration-start` dibuat di masa lalu supaya pendaftaran di local langsung terbuka.

Cek backend sudah jalan: buka `http://127.0.0.1:4000/health`. Hasilnya harus `"status":"ok"`.

### 3. Frontend

Buka terminal baru di root repo:

```powershell
pnpm install
pnpm dev
```

### 4. Coba

| Peran | URL | Login |
|---|---|---|
| Pelatih | http://localhost:3000/samurai-dream-cup-ii-2027 | Pilih **Lion Surabaya**, kode `DEMO-D02` |
| Panitia | http://localhost:3000/panitia/login | `admin` / `passwordlokal123` |

### 5. Test backend

```powershell
cd backend
npm test
```

Test memakai PostgreSQL embedded, jadi tidak perlu database atau Redis yang sedang jalan.

### Masalah yang sering muncul

| Gejala | Penyebab / solusi |
|---|---|
| Halaman pendaftaran: "Data event gagal dimuat" | Backend belum jalan, atau `seed-master` belum dijalankan |
| Login: "Origin tidak valid" | `APP_ORIGINS` di `backend/.env` harus sama persis dengan alamat frontend (`http://localhost:3000`) |
| Backend: `DATABASE_URL wajib diisi` | File `backend/.env` belum dibuat |
| Backend: `TZ harus UTC` | Hapus variabel `TZ` dari environment Windows, atau set ke `UTC` |
| Error 503 "Layanan sementara tidak tersedia" | PostgreSQL atau Redis mati |
| Login ditolak terus | Kena batas 10 percobaan per 15 menit; tunggu, atau restart Redis di local |

---

## Staging

> ⚠️ **Push ke branch `master` otomatis deploy frontend ke VPS** lewat [.github/workflows/ci.yml](.github/workflows/ci.yml). Uji dulu di staging sebelum merge ke `master`.

Langkah di bawah menjalankan backend langsung dengan Node + pm2. Kalau server memakai Docker, lihat [Backend dengan Docker](#backend-dengan-docker) di bagian bawah.

### 1. Siapkan server

- Node.js 20+, PostgreSQL, Redis (bisa container)
- Buat database khusus staging, misalnya `shidokan_staging`. Jangan memakai database production.

### 2. Environment backend

Buat `backend/.env` di server. Jangan di-commit.

```env
NODE_ENV=production
APP_ENV=staging
PORT=4000
HOST=127.0.0.1
TZ=UTC
DATABASE_URL=postgres://USER:PASSWORD@127.0.0.1:5432/shidokan_staging
REDIS_URL=redis://127.0.0.1:6379/1
APP_ORIGINS=https://staging.domain-kamu
CHAOS_ENABLED=false
RECEIPT_MAX_BYTES=5242880
```

Catatan:

- `APP_ORIGINS` wajib `https://` di staging/production. Kalau tidak, backend menolak start.
- Di staging/production, cookie dikirim dengan flag `Secure`, jadi situs **harus** diakses lewat HTTPS.
- Pakai nomor database Redis yang berbeda dari production (`/1` vs `/0`) bila Redis-nya dipakai bersama.

### 3. Build, migrasi, seed

Di staging/production setiap script wajib diberi `--confirm-db=<nama database>`. Ini pengaman supaya tidak salah menulis ke database lain.

```bash
cd backend
npm ci
npm run build

npm run db:migrate -- --confirm-db=shidokan_staging
npm run db:seed-master -- --registration-start=2026-12-15T01:00:00Z --confirm-db=shidokan_staging
npm run db:seed-dojos -- --out=/root/rahasia/kode-akses-staging.csv --confirm-db=shidokan_staging
npm run db:seed-demo -- --confirm-db=shidokan_staging

ADMIN_USERNAME=admin ADMIN_NAME="Panitia" ADMIN_PASSWORD='<minimal 12 karakter>' ADMIN_ROLE=2 \
  npm run admin:create -- --confirm-db=shidokan_staging
```

- `--registration-start` adalah waktu buka pendaftaran dalam UTC. `2026-12-15T01:00:00Z` sama dengan 15 Des 2026 pukul 08.00 WIB.
- `--out` tidak boleh menunjuk file yang sudah ada. Simpan di luar folder repo.

#### Uji deadline di staging (Early Bird → Normal, lalu tutup)

Majukan deadline ke beberapa menit dari sekarang. Event dan data atlet tetap; hanya tanggalnya yang berubah. Nilai bisa ISO UTC atau relatif (`+30s`, `+5m`, `+2h`, `+1d`).

```bash
npm run db:seed-master -- --early-bird-end=+3m --registration-end=+6m --confirm-db=shidokan_staging
```

Buka dashboard dojo: sebelum menit ke-3 atlet baru dapat harga Early Bird, setelahnya Normal (tanpa tas lipat), dan setelah menit ke-6 dashboard hanya-baca. Selesai uji, **wajib** kembalikan ke tanggal resmi (1 Jan & 16 Jan 2027, 00.00 WIB):

```bash
npm run db:seed-master -- --restore-deadlines --confirm-db=shidokan_staging
```

Mengubah deadline event yang sudah ada ditolak di production. Kalau `registration-start` staging masih di masa depan, tambahkan `--registration-start=-1m` supaya pendaftaran langsung terbuka.

### 4. Jalankan backend

```bash
pm2 start dist/server.js --name shidokan-backend-staging --cwd /path/ke/repo/backend
pm2 save
```

Kalau isi `.env` berubah, `pm2 restart` tetap memakai env lama. Jalankan `pm2 delete shidokan-backend-staging` lalu `start` lagi.

Cek: `curl http://127.0.0.1:4000/health` harus mengembalikan `"app_env":"staging"` dan nama database staging.

### 5. Frontend dan Nginx

Arahkan `/api/` ke backend, dan path lainnya ke frontend:

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:4000/;          # garis miring di akhir = prefix /api dibuang
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 21m;                   # PDF juklak maks. 20 MB; bukti transfer tetap dibatasi 5 MB oleh backend
}
location / {
    proxy_pass http://127.0.0.1:3002;
}
```

Batas `client_max_body_size` harus lebih besar dari file terbesar yang diunggah, yaitu PDF Technical Handbook (backend menerima sampai 20 MB). Kalau terlalu kecil, Nginx menolak upload dengan error 413 sebelum request sampai ke backend. Batas per jenis file tetap dijaga backend: bukti transfer 5 MB, body JSON 64 KB.

#### Gzip dan batas request di Nginx

Backend sudah membatasi request per IP per menit (semua 300, tulis 60, upload 10; lihat `backend/src/lib/rate-limit.ts`). Batas di Nginx adalah lapisan pertama: banjir request ditolak sebelum sampai ke Node. Angkanya sengaja lebih longgar dari backend supaya hanya menahan banjir, bukan pemakaian normal. Gzip membuat JSON dashboard 5–10 kali lebih kecil saat dikirim (terasa di internet HP).

Buat `/etc/nginx/conf.d/shidokan-limit.conf` (file di `conf.d/` otomatis masuk blok `http`):

```nginx
# 10 request/detik per IP, sesaat boleh 40 lebih (buka dashboard memanggil beberapa endpoint sekaligus).
limit_req_zone $binary_remote_addr zone=shidokan_api:10m rate=10r/s;
limit_req_status 429;

# Cek dulu `grep -n gzip /etc/nginx/nginx.conf`: kalau sudah ada `gzip on;`, hapus baris gzip on di bawah
# (directive ganda membuat nginx -t gagal). Gambar dan PDF tidak dikompres karena sudah terkompresi.
gzip on;
gzip_vary on;
gzip_proxied any;
gzip_comp_level 5;
gzip_min_length 1024;
gzip_types application/json application/javascript text/css text/plain image/svg+xml;
```

Lalu tambahkan satu baris di `location /api/`:

```nginx
location /api/ {
    limit_req zone=shidokan_api burst=40 nodelay;
    # ... baris proxy_pass dan lainnya tetap
}
```

Terapkan: `nginx -t && systemctl reload nginx`. Kalau situs di belakang proxy Cloudflare (awan oranye), `$binary_remote_addr` berisi IP Cloudflare, bukan pengunjung: pasang dulu `real_ip_header CF-Connecting-IP` dengan daftar IP Cloudflare, atau semua pengunjung akan berbagi satu batas.

Kenapa lewat Nginx, bukan lewat proxy Next.js:

- **Rate limit login.** Hanya login **gagal** yang dihitung (per IP dan per akun, jendela 15 menit): setelah 3 kali salah wajib captcha (Cloudflare Turnstile), setelah 10 kali salah pada satu akun (atau 30 dari satu IP) ditolak 15 menit. Backend memakai IP asli pengunjung dari `X-Forwarded-For` yang **ditimpa** Nginx (`$remote_addr`), dan hanya mempercayainya dari alamat di `TRUST_PROXY`. Kalau semua request lewat Next.js atau `TRUST_PROXY` salah, semua pengunjung terlihat sebagai satu IP dan saling memblokir. Cek di log: `remoteAddress` harus berisi IP pengunjung yang berbeda-beda.
- **Docker.** Kalau frontend jalan di container Docker, `127.0.0.1` di dalam container bukan server host. Kalau tetap mau memakai proxy Next.js, set `BACKEND_URL` **saat build** (`next build`) ke alamat yang bisa dijangkau dari container.

### 6. Production

Langkahnya sama dengan staging, dengan perbedaan berikut:

- `APP_ENV=production`, database dan domain production
- `--registration-start` diisi tanggal buka resmi dari panitia
- **Jangan** jalankan `seed-demo` (script ini memang akan menolak)
- Sertakan `--contacts=` kalau data kontak pelatih sudah ada
- Simpan file `--out` di tempat aman, bagikan kode ke pelatih, lalu hapus file tersebut

Master harga dan deadline otomatis terkunci begitu pendaftaran dibuka. Pastikan `master-data.ts` sudah final sebelum `seed-master` dijalankan di production.

### Backend dengan Docker

Image backend dibuat dari [backend/Dockerfile](backend/Dockerfile) (Node 22, jalan sebagai user non-root, `TZ=UTC`, port 4000, ada healthcheck `/health`). Konfigurasi diberikan lewat environment Compose; file `.env` tidak ikut ke image.

Tambahkan service ini ke `docker-compose.yml` di server (di samping `web-shidokan`):

```yaml
  backend-shidokan:
    build: ./shidokan/backend
    restart: unless-stopped
    env_file: ./shidokan-backend.env        # simpan di luar repo, jangan di-commit
    ports:
      - "127.0.0.1:4000:4000"               # hanya bisa diakses Nginx di host, tidak terbuka ke internet
    extra_hosts:
      - "host.docker.internal:host-gateway" # bila Postgres/Redis jalan langsung di host
```

Isi `shidokan-backend.env` (production):

```env
NODE_ENV=production
APP_ENV=production
DATABASE_URL=postgres://shidokan:<password>@host.docker.internal:5432/shidokan_prod
REDIS_URL=redis://host.docker.internal:6379/0
APP_ORIGINS=https://<domain-production>
CHAOS_ENABLED=false
```

Kalau Postgres/Redis juga berupa service di Compose yang sama, pakai nama service-nya sebagai host (misalnya `@postgres:5432`) dan hapus `extra_hosts`. Postgres di host harus menerima koneksi dari jaringan Docker (`listen_addresses` dan `pg_hba.conf`).

Script database dijalankan dari image yang sama:

```bash
cd /srv/app
docker compose build backend-shidokan

# Backup dulu, lalu migrasi (aman diulang)
pg_dump -Fc shidokan_prod > ~/backup/shidokan_prod_$(date +%F_%H%M).dump
docker compose run --rm backend-shidokan node dist/scripts/migrate.js --confirm-db=shidokan_prod

# Sekali saja saat pertama: event, dojo, akun panitia
docker compose run --rm backend-shidokan node dist/scripts/seed-master.js --registration-start=<ISO UTC> --confirm-db=shidokan_prod
docker compose run --rm -v ~/rahasia:/out backend-shidokan node dist/scripts/seed-dojos.js --out=/out/kode-akses.csv --confirm-db=shidokan_prod
docker compose run --rm -e ADMIN_USERNAME=admin -e ADMIN_NAME="Panitia" -e ADMIN_PASSWORD='<min 12 karakter>' -e ADMIN_ROLE=2 \
  backend-shidokan node dist/scripts/create-admin.js --confirm-db=shidokan_prod

# Jalankan / perbarui
docker compose up -d backend-shidokan
curl http://127.0.0.1:4000/health    # harus "app_env":"production" dan database shidokan_prod
```

Folder `~/rahasia` harus bisa ditulis oleh user di dalam container (uid 1000). Perubahan `env_file` berlaku setelah `docker compose up -d` (container dibuat ulang), tidak perlu `pm2 delete` seperti cara manual.

CI hanya me-rebuild `web-shidokan`. Backend tetap di-update manual dengan langkah di atas, supaya migrasi dan backup selalu dijalankan dengan sadar.

### Backend di k3s (VPS production)

**Cara cepat:** pakai script [deploy/vps/shidokan-backend.sh](deploy/vps/shidokan-backend.sh) dari folder repo di VPS:

```bash
cd /srv/app/shidokan
./deploy/vps/shidokan-backend.sh setup     # sekali di awal (tanya domain, nomor Redis, tanggal buka, akun panitia)
./deploy/vps/shidokan-backend.sh deploy    # setiap rilis: pull, backup, build, deploy bergiliran, cek /health
./deploy/vps/shidokan-backend.sh status    # kondisi backend
./deploy/vps/shidokan-backend.sh logs      # log backend
./deploy/vps/shidokan-backend.sh rollback  # kembali ke versi sebelumnya
./deploy/vps/shidokan-backend.sh captcha   # isi kunci Cloudflare Turnstile (captcha setelah 3 kali login salah)
```

**Captcha:** buat widget gratis di dash.cloudflare.com → Turnstile → Add widget (hostname = domain situs, mode *Managed*; domain tidak perlu dipindah ke Cloudflare), lalu jalankan `captcha` dan tempel site key + secret key. Tanpa kunci, captcha nonaktif tapi batas percobaan tetap berlaku.

Langkah manual di bawah ini adalah isi script tersebut, untuk referensi.

**Ketahanan:** backend berjalan **2 replika** dengan rolling update (`maxUnavailable: 0`), jadi deploy tidak memutus layanan dan satu pod yang crash tidak membuat backend mati. Migrasi berjalan otomatis di **initContainer** setiap pod start, sebelum pod menerima traffic; advisory lock di Postgres membuat dua pod tidak memigrasi bersamaan. Bila migrasi gagal, pod baru tidak pernah ready dan versi lama tetap melayani. `preStop` 5 detik memberi waktu request yang sedang berjalan selesai. Liveness hanya cek port (TCP), supaya Postgres/Redis yang down tidak memicu restart berulang; readiness tetap memakai `/health`.

Di VPS, Postgres dan Redis berjalan di k3s (namespace `default`, service `postgres` dan `redis`, tipe ClusterIP), dengan backup harian dari CronJob `postgres-backup`. Backend ikut dijalankan di k3s memakai [deploy/k8s/shidokan-backend.yaml](deploy/k8s/shidokan-backend.yaml), jadi port database tidak perlu dibuka ke luar.

**Pertama kali**

```bash
cd /srv/app/shidokan && git fetch origin && git checkout <branch/tag yang dirilis> && git pull

# 1. Database: cek ada, buat bila belum (user/password Postgres lihat Deployment/Secret postgres)
kubectl exec deploy/postgres -- psql -U <user> -c '\l'
kubectl exec deploy/postgres -- psql -U <user> -c 'CREATE DATABASE shidokan_prod'

# 2. Redis: pilih nomor DB yang belum dipakai aplikasi lain (lihat "db3:" dst.)
kubectl exec deploy/redis -- redis-cli info keyspace

# 3. Image: build dengan Docker, impor ke containerd k3s
docker build -t shidokan-backend:latest backend
docker save shidokan-backend:latest | k3s ctr images import -

# 4. Secret (tidak pernah di-commit)
kubectl create secret generic shidokan-backend-env \
  --from-literal=DATABASE_URL='postgres://<user>:<password>@postgres:5432/shidokan_prod' \
  --from-literal=REDIS_URL='redis://redis:6379/<nomor-db-kosong>' \
  --from-literal=APP_ORIGINS='https://<domain-production>'

# 5. Pastikan clusterIP 10.43.200.40 belum dipakai, cek manifest, lalu terapkan
kubectl get svc -A | grep 10.43.200.40
kubectl apply --dry-run=server -f deploy/k8s/shidokan-backend.yaml
kubectl apply -f deploy/k8s/shidokan-backend.yaml
kubectl rollout status deploy/shidokan-backend

# 6. Isi database (sekali). Migrasi sudah jalan otomatis di initContainer.
#    Pakai SATU pod yang sama untuk semua langkah (ada 2 replika), supaya kubectl cp menemukan file-nya.
POD=$(kubectl get pod -l app=shidokan-backend --field-selector=status.phase=Running -o jsonpath='{.items[0].metadata.name}')
B="kubectl exec $POD --"
$B node dist/scripts/seed-master.js --registration-start=<ISO UTC> --confirm-db=shidokan_prod
$B node dist/scripts/seed-dojos.js --out=/tmp/kode-akses.csv --confirm-db=shidokan_prod
kubectl cp default/$POD:/tmp/kode-akses.csv /root/rahasia/kode-akses.csv
$B rm /tmp/kode-akses.csv
$B env ADMIN_USERNAME=admin ADMIN_NAME="Panitia" \
  ADMIN_PASSWORD='<min 12 karakter>' ADMIN_ROLE=2 node dist/scripts/create-admin.js --confirm-db=shidokan_prod

# 7. Cek dari host
curl http://10.43.200.40:4000/health   # "app_env":"production", database shidokan_prod
```

Nginx: arahkan `location /api/` ke `proxy_pass http://10.43.200.40:4000/;` (lihat contoh blok Nginx di atas), lalu `nginx -t && systemctl reload nginx`.

**Update versi baru**

```bash
cd /srv/app/shidokan && git pull
kubectl create job --from=cronjob/postgres-backup pre-deploy-$(date +%Y%m%d%H%M)   # backup dulu
docker build -t shidokan-backend:latest backend
docker save shidokan-backend:latest | k3s ctr images import -
kubectl rollout restart deploy/shidokan-backend && kubectl rollout status deploy/shidokan-backend   # migrasi otomatis
```

Rollback cepat: `kubectl rollout undo deploy/shidokan-backend` hanya berguna bila image lama masih bertag berbeda (script memberi tag per commit); cara paling aman adalah checkout commit sebelumnya lalu ulangi build + impor + restart. Migrasi bersifat aditif, jadi tidak perlu dibatalkan.

**Hindari deploy backend di hari deadline** (sekitar 31 Des–1 Jan dan 15–16 Jan): merge ke `master` langsung memicu deploy otomatis dari CI.

---

## Backup & restore database

Backup `shidokan_prod` dibuat otomatis setiap hari oleh CronJob `postgres-backup` di k3s. Filenya ada di `/srv/backups/postgres/shidokan_prod_YYYYMMDD-HHMMSS.dump` (format `pg_dump -Fc`), dan salinannya disimpan di Backblaze B2.

Ada tiga script, masing-masing untuk keperluan berbeda:

| Script | Kapan dipakai | Jalan di | Menyentuh production? |
|---|---|---|---|
| [deploy/vps/restore-test.sh](deploy/vps/restore-test.sh) | Rutin, untuk memastikan backup bisa di-restore | VPS | Tidak |
| [deploy/local/restore-local.ps1](deploy/local/restore-local.ps1) | Mengecek isi backup atau mencari bug dengan data asli di laptop | Laptop Windows | Tidak |
| [deploy/vps/restore-prod.sh](deploy/vps/restore-prod.sh) | **Darurat saja**: data production hilang atau rusak | VPS | **Ya** |

### Uji backup di VPS

```bash
./deploy/vps/restore-test.sh                          # dump terbaru di /srv/backups/postgres
./deploy/vps/restore-test.sh shidokan_prod --from-b2  # uji salinan di Backblaze B2
```

Script ini me-restore ke container Postgres sementara, menampilkan jumlah baris per tabel, lalu menghapus container tersebut.

### Coba backup di laptop

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\local\restore-local.ps1 -Server user@ip-vps
```

Data masuk ke database terpisah `shidokan_prodcopy` di Docker lokal, jadi database dev tidak tertimpa. Panduan lengkapnya ada di [backend/README.md](backend/README.md#mencoba-backup-production-di-laptop).

> ⚠️ Dump production berisi **data pribadi** (nomor HP pelatih, data atlet, bukti transfer, kode akses dojo, hash password panitia). Jangan dibagikan atau di-commit, dan hapus dari laptop setelah selesai. Script menghapus file dump otomatis, kecuali dijalankan dengan `-KeepDump`.

### Restore darurat ke production

```bash
./deploy/vps/restore-prod.sh /srv/backups/postgres/shidokan_prod_YYYYMMDD-HHMMSS.dump
```

Script ini dirancang aman:

1. File dump dicek dulu sebelum apa pun diubah.
2. Kondisi production **saat ini** di-backup dulu.
3. Restore masuk ke database **baru**, jadi production tetap melayani selama proses berjalan.
4. Jumlah baris data lama dan baru ditampilkan, lalu harus dikonfirmasi dengan mengetik `YA`.
5. Database ditukar, dan backend mati sekitar 30 detik.
6. Database lama tidak dihapus, tapi disimpan sebagai `shidokan_prod_old_<waktu>`. Kalau hasilnya salah, perintah untuk mengembalikannya dicetak di akhir script.

**Semua data yang masuk setelah waktu backup itu akan hilang dari database aktif**, misalnya atlet atau bukti transfer yang ditambahkan setelahnya. Pilih file dump yang paling baru, dan sebaiknya beri tahu pelatih bila ada data yang perlu diisi ulang.
