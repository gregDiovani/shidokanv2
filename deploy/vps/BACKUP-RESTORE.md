# Manual Backup & Restore Database Shidokan

Panduan ini menjelaskan cara backup database `shidokan_prod` berjalan, cara mengecek bahwa backup bisa dipakai, dan cara mengembalikan data kalau terjadi masalah.

> **Aturan utama:** di production, jangan pernah restore langsung ke `shidokan_prod`. Selalu pakai `restore-prod.sh`, karena script itu membuat backup dulu dan menyimpan database lama.

---

## 1. Gambaran singkat

| Apa | Kapan | Disimpan di | Disimpan berapa lama |
|---|---|---|---|
| Backup harian semua database | 02:00 WIB | VPS: `/srv/backups/postgres` | 14 hari |
| Salinan offsite, terenkripsi | 03:00 WIB | Backblaze B2: `b2crypt:postgres` | 30 hari |
| Backup sebelum deploy | setiap `shidokan-backend.sh deploy` | VPS: `/srv/backups/postgres` | 14 hari |

Siapa yang menjalankan:

- **Backup harian:** CronJob k3s `postgres-backup` (`/srv/app/k8s/postgres/postgres-backup-cronjob.yaml`).
- **Salinan offsite:** systemd timer `offsite-backup`, yang menjalankan `/usr/local/bin/offsite-backup.sh`.

Format nama file: `shidokan_prod_YYYYMMDD-HHMMSS.dump`. Jamnya dalam UTC, jadi backup 02:00 WIB tertulis `190002` di hari sebelumnya.

Istilah:

- **Dump:** file hasil `pg_dump`, berisi seluruh isi satu database.
- **Restore:** memasukkan isi dump ke sebuah database.
- **Offsite:** salinan di luar VPS. Kalau VPS rusak atau hilang, data tetap ada.

---

## 2. Cek harian: apakah backup jalan?

Semua perintah dijalankan sebagai root di VPS.

```bash
# Backup terbaru di VPS (harus ada file dari 24 jam terakhir)
ls -lht /srv/backups/postgres/shidokan_prod_* | head -3

# Status CronJob dan job terakhir
kubectl get cronjob postgres-backup
kubectl get jobs --sort-by=.metadata.creationTimestamp | tail -3

# Status salinan offsite ke B2 (harus diakhiri "Finished")
systemctl list-timers offsite-backup.timer
journalctl -u offsite-backup -n 5 --no-pager

# Isi B2, hanya baca
rclone ls b2crypt:postgres | grep shidokan_prod | tail -3
```

Kalau ada yang tidak beres, lihat [Bagian 7](#7-kalau-ada-masalah).

---

## 3. Uji restore (aman, lakukan sebulan sekali)

Backup baru terbukti berguna kalau bisa di-restore. Script `restore-test.sh` me-restore dump ke **container Postgres sementara**. Database prod tidak disentuh dan backend tidak di-restart.

```bash
cd /srv/app/shidokan/deploy/vps

./restore-test.sh                          # dump shidokan_prod terbaru di VPS
./restore-test.sh shidokan_prod --from-b2  # dump yang sama, diambil dari B2
```

Hasil yang benar:

- muncul tabel berisi daftar tabel dan jumlah baris;
- baris terakhir `RESTORE OK: ... -> N tabel`;
- untuk `--from-b2`, juga muncul `OK: file di B2 identik dengan lokal`.

Untuk membandingkan dengan prod (hanya membaca statistik, aman):

```bash
kubectl exec deploy/postgres -- psql -U postgres -d shidokan_prod -c \
  "SELECT relname AS tabel, n_live_tup AS baris FROM pg_stat_user_tables ORDER BY relname;"
```

Jumlah baris boleh sedikit berbeda, karena prod terus bertambah sejak backup dibuat. Tapi daftar tabelnya harus sama, dan jumlah barisnya tidak boleh jauh lebih sedikit.

Untuk mengecek isinya secara manual, misalnya mencari data tertentu:

```bash
KEEP=1 ./restore-test.sh
docker exec -it pg-restore-test psql -U postgres -d restore_test
# selesai:
docker rm -f pg-restore-test
```

---

## 4. Restore darurat ke production

Hanya dilakukan kalau data di `shidokan_prod` hilang atau rusak, misalnya terhapus tidak sengaja atau migrasi yang salah.

### 4.1 Sebelum mulai

1. **Tentukan file backup mana yang dipakai.** Pilih backup terakhir *sebelum* masalah terjadi:
   ```bash
   ls -lht /srv/backups/postgres/shidokan_prod_*
   ```
2. **Uji dulu file itu** dengan `restore-test.sh`. Script ini memakai dump terbaru. Kalau perlu file yang lebih lama, jalankan dengan `KEEP=1`, lalu cek isinya.
3. **Beri tahu panitia atau pengguna.** Backend akan mati sekitar 30 detik.
4. **Pahami akibatnya:** semua data yang masuk *setelah* backup itu dibuat tidak akan ada di database aktif. Data itu tetap tersimpan di database lama (lihat 4.3).

### 4.2 Jalankan

```bash
cd /srv/app/shidokan/deploy/vps
./restore-prod.sh /srv/backups/postgres/shidokan_prod_YYYYMMDD-HHMMSS.dump
```

Script ini berjalan dalam 6 langkah dan **dua kali meminta konfirmasi**:

| Langkah | Yang terjadi | Prod |
|---|---|---|
| 1 | File dump dicek utuh atau tidak | tetap jalan |
| — | **Ketik `shidokan_prod`** untuk lanjut | |
| 2 | Backup kondisi prod saat ini (job `pre-restore-…`) | tetap jalan |
| 3 | Restore ke database baru `shidokan_prod_restore_<waktu>` | tetap jalan |
| 4 | Jumlah baris lama dan baru ditampilkan berdampingan | tetap jalan |
| — | **Ketik `YA`** untuk menukar. Kalau tidak, script berhenti dan prod tidak berubah | |
| 5 | Backend dimatikan, nama database ditukar, backend dinyalakan lagi | **mati ±30 detik** |
| 6 | Cek `/health` backend | jalan lagi |

Kalau gagal di langkah 1–4, prod tidak berubah sama sekali.

### 4.3 Setelah restore

- Database lama disimpan sebagai `shidokan_prod_old_<waktu>`. Jangan dihapus dulu.
- Buka website dan cek: login panitia, daftar atlet, dan pendaftaran.
- Kalau ada data yang masuk setelah backup dan perlu diselamatkan, ambil dari `shidokan_prod_old_<waktu>`.
- Kalau semua sudah benar setelah beberapa hari, hapus database lama. Perintahnya dicetak di akhir script.

### 4.4 Membatalkan restore (rollback)

Di akhir, script mencetak perintah lengkap untuk kembali ke database lama. Simpan output itu. Polanya:

```bash
kubectl scale deploy/shidokan-backend --replicas=0
kubectl exec deploy/postgres -- psql -U postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='shidokan_prod';"
kubectl exec deploy/postgres -- psql -U postgres -c "ALTER DATABASE shidokan_prod RENAME TO shidokan_prod_gagal_<waktu>;"
kubectl exec deploy/postgres -- psql -U postgres -c "ALTER DATABASE shidokan_prod_old_<waktu> RENAME TO shidokan_prod;"
kubectl scale deploy/shidokan-backend --replicas=2
```

---

## 5. Kalau VPS hilang total: ambil backup dari B2

File di B2 terenkripsi. Untuk membukanya, Anda perlu:

1. **Akun Backblaze B2**: key ID dan application key.
2. **Password enkripsi rclone**: aslinya di `/root/backup-secrets/b2-crypt.txt` di VPS lama.

> ⚠️ Kalau password enkripsi hanya ada di VPS dan VPS-nya hilang, **backup di B2 tidak bisa dibuka sama sekali**. Simpan salinannya di password manager *sekarang*, jangan tunggu sampai ada masalah.

Langkah di server baru:

```bash
# 1. Pasang rclone, lalu buat dua remote:
#    - "b2"      tipe b2, isi key ID dan application key
#    - "b2crypt" tipe crypt, remote = b2:<nama-bucket>, password dari b2-crypt.txt
rclone config

# 2. Cek isinya bisa dibaca (nama file harus terlihat normal, bukan acak)
rclone ls b2crypt:postgres | grep shidokan_prod | tail -5

# 3. Unduh dump yang dibutuhkan beserta globals (role/user)
mkdir -p /srv/backups/postgres
rclone copy b2crypt:postgres /srv/backups/postgres --include 'shidokan_prod_YYYYMMDD-*.dump' -v
rclone copy b2crypt:postgres /srv/backups/postgres --include 'globals_YYYYMMDD-*.sql' -v
```

Setelah Postgres baru berjalan, buat ulang role dari file `globals_*.sql`, lalu restore dump ke `shidokan_prod` yang masih kosong. Karena server baru belum melayani pengguna, langkah ini aman dilakukan langsung.

---

## 6. Yang tidak boleh dilakukan di production

- ❌ `pg_restore` atau `psql < file.sql` langsung ke `shidokan_prod`. Pakai `restore-prod.sh`.
- ❌ `DROP DATABASE`, `DROP TABLE`, atau `TRUNCATE` tanpa backup baru.
- ❌ `UPDATE` atau `DELETE` manual tanpa `WHERE`, dan tanpa mencobanya dulu di dalam `BEGIN; … ROLLBACK;`.
- ❌ `kubectl delete pvc postgres-pvc` atau menghapus deployment `postgres`. Seluruh data ada di sana.
- ❌ Menghapus atau mengubah file di `/srv/backups/postgres` atau `/root/backup-secrets` secara manual.
- ❌ Menjalankan `offsite-backup.sh` dari laptop, atau memakai bucket B2 prod untuk percobaan. Script itu ikut menghapus file lama di B2.
- ❌ Restore dari Postgres Docker Compose. Database yang aktif adalah yang ada di k3s.
- ❌ Membagikan atau meng-commit `b2-crypt.txt`, `/root/rahasia/*`, `api-secret.yaml`, atau deploy key.

---

## 7. Kalau ada masalah

| Gejala | Kemungkinan penyebab | Cek |
|---|---|---|
| Tidak ada dump baru di `/srv/backups/postgres` | CronJob gagal | `kubectl get jobs`, lalu `kubectl logs job/<nama-job>` |
| `journalctl -u offsite-backup` berisi `PERINGATAN: tidak ada dump lokal baru` | CronJob gagal, jadi tidak ada yang disalin | sama seperti di atas |
| Offsite gagal upload | Kunci B2 kedaluwarsa atau internet bermasalah | `rclone lsd b2:` |
| `restore-test.sh` gagal di `pg_restore` | File dump rusak | Coba dump hari sebelumnya, lalu laporkan |
| Disk penuh | Backup menumpuk | `df -h /`, lalu `du -sh /srv/backups/postgres` |

---

## 8. Checklist bulanan

- [ ] `./restore-test.sh` → `RESTORE OK`
- [ ] `./restore-test.sh shidokan_prod --from-b2` → `RESTORE OK` dan `identik`
- [ ] Daftar tabel hasil restore sama dengan prod
- [ ] Password enkripsi B2 masih tersimpan di password manager
- [ ] Ruang disk VPS masih cukup (`df -h /`)
