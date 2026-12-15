#!/bin/bash
# Uji restore backup Postgres TANPA menyentuh database prod.
# Restore dilakukan ke container Postgres sementara, lalu container dihapus.
#
# Pemakaian:
#   ./restore-test.sh                          # dump shidokan_prod terbaru di /srv/backups/postgres
#   ./restore-test.sh qunang                   # dump terbaru database lain
#   ./restore-test.sh shidokan_prod --from-b2  # ambil dump dari Backblaze B2 (uji offsite)
#   KEEP=1 ./restore-test.sh                   # container tidak dihapus, untuk dicek manual
set -euo pipefail

DB_NAME="${1:-shidokan_prod}"
FROM_B2="${2:-}"
BACKUP_DIR=/srv/backups/postgres
WORK_DIR=$(mktemp -d /tmp/restore-test.XXXXXX)
CONTAINER=pg-restore-test
TEST_DB=restore_test

cleanup() {
  if [ "${KEEP:-0}" != "1" ]; then
    docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
    rm -rf "$WORK_DIR"
  else
    echo "KEEP=1: container $CONTAINER dan $WORK_DIR dibiarkan. Hapus manual: docker rm -f $CONTAINER; rm -rf $WORK_DIR"
  fi
}
trap cleanup EXIT

latest=$(ls -t "$BACKUP_DIR/${DB_NAME}"_[0-9]*.dump 2>/dev/null | head -1 || true)
[ -n "$latest" ] || { echo "Tidak ada dump untuk $DB_NAME di $BACKUP_DIR" >&2; exit 1; }
dump_file=$(basename "$latest")

if [ "$FROM_B2" = "--from-b2" ]; then
  # Pakai dump terbaru yang SUDAH ada di B2: dump lokal yang baru dibuat (mis. pre-deploy)
  # belum tersalin sampai offsite-backup berikutnya jalan.
  dump_file=$(rclone lsf b2crypt:postgres --include "${DB_NAME}_[0-9]*.dump" | sort | tail -1)
  [ -n "$dump_file" ] || { echo "GAGAL: tidak ada dump $DB_NAME di B2" >&2; exit 1; }
  latest="$BACKUP_DIR/$dump_file"
  echo "== Unduh $dump_file dari B2 (hanya baca)"
  rclone copy b2crypt:postgres "$WORK_DIR" --include "$dump_file" -v
  [ -f "$WORK_DIR/$dump_file" ] || { echo "GAGAL: $dump_file tidak ada di B2" >&2; exit 1; }
  if cmp -s "$WORK_DIR/$dump_file" "$latest"; then
    echo "OK: file di B2 identik dengan lokal"
  else
    echo "PERINGATAN: file di B2 berbeda dengan lokal" >&2
  fi
else
  cp "$latest" "$WORK_DIR/"
fi

echo "== Uji restore: $dump_file ($(du -h "$WORK_DIR/$dump_file" | cut -f1))"
docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
# Tanpa -p: port tidak dibuka ke luar. Folder kerja dipasang read-only.
docker run -d --name "$CONTAINER" -e POSTGRES_PASSWORD=restore-test \
  -v "$WORK_DIR":/backups:ro postgres:16 >/dev/null

for _ in $(seq 1 30); do
  docker exec "$CONTAINER" pg_isready -U postgres >/dev/null 2>&1 && break
  sleep 1
done

docker exec "$CONTAINER" createdb -U postgres "$TEST_DB"
docker exec "$CONTAINER" pg_restore -U postgres -d "$TEST_DB" --no-owner --no-acl --exit-on-error "/backups/$dump_file"
docker exec "$CONTAINER" psql -U postgres -d "$TEST_DB" -qc "ANALYZE;"

echo "== Jumlah baris per tabel (hasil restore)"
docker exec "$CONTAINER" psql -U postgres -d "$TEST_DB" -c \
  "SELECT relname AS tabel, n_live_tup AS baris FROM pg_stat_user_tables ORDER BY relname;"

table_count=$(docker exec "$CONTAINER" psql -U postgres -d "$TEST_DB" -Atc \
  "SELECT count(*) FROM pg_stat_user_tables;")
[ "$table_count" -gt 0 ] || { echo "GAGAL: restore tidak menghasilkan tabel" >&2; exit 1; }

echo "RESTORE OK: $dump_file -> $table_count tabel"
