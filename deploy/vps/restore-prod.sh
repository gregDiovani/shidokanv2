#!/usr/bin/env bash
# Restore database shidokan_prod dari file backup (.dump) — HANYA untuk keadaan darurat
# (data hilang/rusak). Untuk sekadar menguji backup, pakai restore-test.sh.
#
#   ./restore-prod.sh /srv/backups/postgres/shidokan_prod_YYYYMMDD-HHMMSS.dump
#
# Kenapa aman:
#   1. File dump dicek dulu (pg_restore --list) sebelum apa pun diubah.
#   2. Backup kondisi prod SAAT INI dibuat dulu (job dari CronJob postgres-backup).
#   3. Restore masuk ke database BARU (shidokan_prod_restore_<waktu>); prod tetap melayani.
#   4. Jumlah baris lama vs baru ditampilkan, lalu harus konfirmasi lagi.
#   5. Tukar nama database hanya beberapa detik (backend dimatikan sebentar).
#   6. Database lama TIDAK dihapus, disimpan sebagai shidokan_prod_old_<waktu> untuk rollback.
set -euo pipefail

NS=default
APP=shidokan-backend
DB_NAME=shidokan_prod
DB_USER=shidokan
SERVICE_IP=10.43.200.40

k() { kubectl -n "$NS" "$@"; }
info() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mGAGAL: %s\033[0m\n' "$*" >&2; exit 1; }
psql_admin() { k exec deploy/postgres -- psql -U postgres -v ON_ERROR_STOP=1 -tAc "$1"; }
row_counts() {
  k exec deploy/postgres -- psql -U postgres -d "$1" -c \
    "SELECT relname AS tabel, n_live_tup AS baris FROM pg_stat_user_tables ORDER BY relname;"
}

dump_file="${1:-}"
[[ -n $dump_file ]] || die "pakai: $0 /srv/backups/postgres/${DB_NAME}_YYYYMMDD-HHMMSS.dump"
[[ -f $dump_file ]] || die "file tidak ada: $dump_file"

timestamp=$(date +%Y%m%d%H%M%S)
new_db="${DB_NAME}_restore_${timestamp}"
old_db="${DB_NAME}_old_${timestamp}"
replicas=$(k get deploy "$APP" -o jsonpath='{.spec.replicas}')

info "1/6 Cek file dump"
pg_list=$(k exec -i deploy/postgres -- pg_restore --list < "$dump_file") || die "file dump rusak / bukan format pg_dump -Fc"
echo "OK: $(echo "$pg_list" | grep -c 'TABLE DATA') tabel berisi data, $(du -h "$dump_file" | cut -f1)"

warn "Ini akan MENGGANTI isi $DB_NAME dengan $dump_file."
warn "Semua data yang masuk SETELAH backup itu dibuat akan hilang dari database aktif"
warn "(tetap tersimpan di $old_db)."
read -r -p "Ketik nama database ($DB_NAME) untuk lanjut: " answer
[[ $answer == "$DB_NAME" ]] || die "dibatalkan"

info "2/6 Backup kondisi prod saat ini"
job="pre-restore-$timestamp"
k create job --from=cronjob/postgres-backup "$job"
k wait --for=condition=complete "job/$job" --timeout=15m || die "backup gagal, restore dihentikan"

info "3/6 Restore ke database baru $new_db (prod masih berjalan)"
psql_admin "CREATE DATABASE $new_db OWNER $DB_USER;"
# --role: semua objek dibuat atas nama user aplikasi, sama seperti database aslinya.
if ! k exec -i deploy/postgres -- pg_restore -U postgres -d "$new_db" \
      --role="$DB_USER" --no-owner --exit-on-error < "$dump_file"; then
  psql_admin "DROP DATABASE IF EXISTS $new_db;"
  die "restore gagal; database baru dihapus, prod tidak berubah"
fi
k exec deploy/postgres -- psql -U postgres -d "$new_db" -qc "ANALYZE;"

info "4/6 Bandingkan jumlah baris"
echo "--- SEKARANG ($DB_NAME)"; row_counts "$DB_NAME"
echo "--- HASIL RESTORE ($new_db)"; row_counts "$new_db"
read -r -p "Tukar ke hasil restore? Backend mati ±30 detik. Ketik YA: " answer
if [[ $answer != "YA" ]]; then
  warn "Tidak ditukar. Prod tidak berubah. Database $new_db dibiarkan untuk dicek;"
  warn "hapus bila tidak perlu: kubectl exec deploy/postgres -- psql -U postgres -c 'DROP DATABASE $new_db;'"
  exit 0
fi

info "5/6 Tukar database (backend dimatikan sebentar)"
k scale "deploy/$APP" --replicas=0
k wait --for=delete pod -l "app=$APP" --timeout=2m || true
psql_admin "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('$DB_NAME','$new_db') AND pid <> pg_backend_pid();" >/dev/null
psql_admin "ALTER DATABASE $DB_NAME RENAME TO $old_db;"
psql_admin "ALTER DATABASE $new_db RENAME TO $DB_NAME;"
k scale "deploy/$APP" --replicas="$replicas"
k rollout status "deploy/$APP" --timeout=5m

info "6/6 Cek backend"
health=$(curl -fsS --retry 10 --retry-delay 3 --retry-all-errors "http://$SERVICE_IP:4000/health" || true)
echo "$health"
[[ $health == *"\"database\":\"$DB_NAME\""* ]] || warn "health tidak sesuai, cek: ./shidokan-backend.sh logs"

cat <<EOF

SELESAI. Database lama disimpan sebagai: $old_db
Backup sebelum restore: job $job (file di /srv/backups/postgres)

Kalau hasil restore ternyata salah, kembalikan:
  kubectl scale deploy/$APP --replicas=0
  kubectl exec deploy/postgres -- psql -U postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$DB_NAME';"
  kubectl exec deploy/postgres -- psql -U postgres -c "ALTER DATABASE $DB_NAME RENAME TO ${DB_NAME}_gagal_$timestamp;"
  kubectl exec deploy/postgres -- psql -U postgres -c "ALTER DATABASE $old_db RENAME TO $DB_NAME;"
  kubectl scale deploy/$APP --replicas=$replicas

Kalau semua sudah benar beberapa hari kemudian, hapus database lama:
  kubectl exec deploy/postgres -- psql -U postgres -c "DROP DATABASE $old_db;"
EOF
