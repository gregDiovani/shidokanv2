#!/usr/bin/env bash
# Kelola backend Samurai Dream Cup di k3s (VPS production).
#
#   ./shidokan-backend.sh setup     sekali di awal: database, secret, deploy, isi data, akun panitia
#   ./shidokan-backend.sh deploy    setiap rilis: git pull, backup, build, deploy bergiliran (migrasi otomatis), cek
#   ./shidokan-backend.sh status    kondisi pod + /health
#   ./shidokan-backend.sh logs      log backend (Ctrl+C untuk keluar)
#   ./shidokan-backend.sh rollback  kembali ke image sebelumnya
#   ./shidokan-backend.sh captcha   isi/ganti kunci Cloudflare Turnstile (captcha login)
#
# Jalankan sebagai root di VPS. Postgres & Redis sudah ada di k3s (namespace default).
set -euo pipefail

REPO_DIR=/srv/app/shidokan
NS=default
APP=shidokan-backend
IMAGE=shidokan-backend
DB_NAME=shidokan_prod
DB_USER=shidokan
SECRET_DIR=/root/rahasia
DB_PASSWORD_FILE=$SECRET_DIR/shidokan-db-password
SERVICE_IP=10.43.200.40
MANIFEST=$REPO_DIR/deploy/k8s/shidokan-backend.yaml

k() { kubectl -n "$NS" "$@"; }
info() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mGAGAL: %s\033[0m\n' "$*" >&2; exit 1; }
psql_admin() { k exec deploy/postgres -- psql -U postgres -tAc "$1"; }
# Dua replika: pilih SATU pod yang berjalan dan pakai terus, supaya file yang dibuat lewat exec
# (mis. CSV kode akses) bisa diambil lagi dengan kubectl cp dari pod yang sama.
BACKEND_POD=
backend_pod() {
  if [[ -z $BACKEND_POD ]]; then
    # Lewati pod lama yang sedang dimatikan (masih "Running" selama masa tenggang).
    BACKEND_POD=$(k get pod -l "app=$APP" --field-selector=status.phase=Running \
      -o go-template='{{range .items}}{{if not .metadata.deletionTimestamp}}{{.metadata.name}}{{"\n"}}{{end}}{{end}}' \
      | head -n1)
    [[ -n $BACKEND_POD ]] || die "tidak ada pod $APP yang berjalan"
  fi
}
in_backend() { backend_pod; k exec "$BACKEND_POD" -- "$@"; }
# Tanpa terminal (CI) tidak ada yang bisa menjawab: anggap "tidak" supaya deploy berhenti aman.
confirm() {
  [[ -t 0 ]] || die "$1 (butuh konfirmasi manual; jalankan script ini langsung di VPS)"
  read -r -p "$1 [ketik ya]: " a; [[ $a == ya ]] || die "dibatalkan"
}

health() {
  local out
  for _ in $(seq 1 30); do
    out=$(curl -sf "http://$SERVICE_IP:4000/health" || true)
    [[ -n $out ]] && break
    sleep 2
  done
  [[ -n $out ]] || die "backend tidak menjawab /health di $SERVICE_IP:4000 (lihat: $0 logs)"
  echo "$out"
  [[ $out == *'"app_env":"production"'* && $out == *"\"database\":\"$DB_NAME\""* ]] \
    || die "health tidak sesuai: harus app_env production dan database $DB_NAME"
}

backup() {
  if k get cronjob postgres-backup >/dev/null 2>&1; then
    local job="pre-deploy-$(date +%Y%m%d%H%M%S)"
    info "Backup database dulu (job $job)"
    k create job --from=cronjob/postgres-backup "$job"
    k wait --for=condition=complete "job/$job" --timeout=15m || die "backup gagal, deploy dihentikan"
  else
    warn "CronJob postgres-backup tidak ditemukan; backup dilewati"
    confirm "Lanjut tanpa backup?"
  fi
}

build_and_import() {
  local tag
  tag=$(git -C "$REPO_DIR" rev-parse --short HEAD)
  info "Build image $IMAGE:$tag"
  docker build -t "$IMAGE:$tag" "$REPO_DIR/backend"
  info "Impor image ke k3s"
  docker save "$IMAGE:$tag" | k3s ctr images import -
  TAG=$tag
}

rollout() {
  info "Deploy $IMAGE:$TAG"
  # Tag per commit (bukan :latest) supaya `rollback` bisa kembali ke image lama; diganti saat apply
  # agar hanya terjadi satu rollout dan perubahan manifest ikut diterapkan.
  sed "s|image: $IMAGE:latest|image: $IMAGE:$TAG|" "$MANIFEST" | k apply -f -
  k annotate "deploy/$APP" kubernetes.io/change-cause="commit $TAG $(date -Is)" --overwrite
  # Pod baru menjalankan migrasi di initContainer, lalu harus ready sebelum pod lama dimatikan.
  # Bila migrasi gagal, pod baru tidak pernah ready dan pod lama tetap melayani.
  if ! k rollout status "deploy/$APP" --timeout=5m; then
    warn "Rollout tidak selesai; log migrasi pod:"
    k logs -l "app=$APP" -c migrate --tail=30 --prefix || true
    die "deploy gagal (versi lama masih berjalan). Perbaiki lalu deploy ulang, atau: $0 rollback"
  fi
  BACKEND_POD=
}

cmd_deploy() {
  k get secret "$APP-env" >/dev/null 2>&1 || die "secret $APP-env belum ada; jalankan dulu: $0 setup"
  info "Ambil kode terbaru"
  git -C "$REPO_DIR" pull --ff-only
  git -C "$REPO_DIR" log -1 --oneline
  backup
  build_and_import
  rollout
  info "Cek kesehatan"
  health
  info "Selesai: backend $TAG berjalan"
}

cmd_setup() {
  [[ -f $MANIFEST ]] || die "$MANIFEST tidak ada; checkout branch/tag yang berisi folder deploy/ dulu"

  read -r -p "Domain production (contoh https://shidokan.id): " origin
  [[ $origin == https://* ]] || die "domain harus diawali https://"
  echo "Nomor database Redis yang dipakai aplikasi lain:"
  k exec deploy/redis -- redis-cli info keyspace | grep '^db' || echo "  (belum ada)"
  read -r -p "Pakai nomor Redis yang KOSONG untuk shidokan (contoh 3): " redis_db
  [[ $redis_db =~ ^[0-9]+$ ]] || die "nomor Redis harus angka"

  info "Database $DB_NAME + user $DB_USER"
  mkdir -p "$SECRET_DIR" && chmod 700 "$SECRET_DIR"
  if [[ ! -s $DB_PASSWORD_FILE ]]; then
    openssl rand -hex 24 > "$DB_PASSWORD_FILE" && chmod 600 "$DB_PASSWORD_FILE"
  fi
  local pw
  pw=$(<"$DB_PASSWORD_FILE")
  if [[ $(psql_admin "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'") == 1 ]]; then
    echo "user $DB_USER sudah ada (password disamakan dengan $DB_PASSWORD_FILE)"
    psql_admin "ALTER USER $DB_USER WITH PASSWORD '$pw'" >/dev/null
  else
    psql_admin "CREATE USER $DB_USER WITH PASSWORD '$pw'" >/dev/null
  fi
  if [[ $(psql_admin "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'") == 1 ]]; then
    echo "database $DB_NAME sudah ada"
  else
    psql_admin "CREATE DATABASE $DB_NAME OWNER $DB_USER" >/dev/null
  fi

  info "Secret $APP-env"
  k delete secret "$APP-env" --ignore-not-found >/dev/null
  k create secret generic "$APP-env" \
    --from-literal=DATABASE_URL="postgres://$DB_USER:$pw@postgres:5432/$DB_NAME" \
    --from-literal=REDIS_URL="redis://redis:6379/$redis_db" \
    --from-literal=APP_ORIGINS="$origin"

  if k get svc -A -o jsonpath='{range .items[*]}{.metadata.name}={.spec.clusterIP}{"\n"}{end}' \
      | grep "=$SERVICE_IP$" | grep -qv "^$APP="; then
    die "clusterIP $SERVICE_IP sudah dipakai service lain; ganti di manifest dan di script ini"
  fi
  sed "s|image: $IMAGE:latest|image: $IMAGE:dryrun|" "$MANIFEST" | k apply --dry-run=server -f - >/dev/null

  build_and_import
  rollout
  health

  info "Isi data event (sekali)"
  read -r -p "Tanggal buka pendaftaran dalam UTC (contoh 2026-12-15T01:00:00Z = 15 Des 08.00 WIB): " start
  in_backend node dist/scripts/seed-master.js --registration-start="$start" --confirm-db="$DB_NAME"

  info "Dojo resmi + kode akses"
  local out="$SECRET_DIR/kode-akses-$(date +%Y%m%d%H%M).csv"
  in_backend rm -f /tmp/kode-akses.csv
  in_backend node dist/scripts/seed-dojos.js --out=/tmp/kode-akses.csv --confirm-db="$DB_NAME"
  if in_backend test -s /tmp/kode-akses.csv; then
    k cp "$BACKEND_POD:/tmp/kode-akses.csv" "$out" >/dev/null
    chmod 600 "$out"
    in_backend rm -f /tmp/kode-akses.csv
    echo "Kode akses tersimpan di $out (bagikan lewat jalur pribadi, lalu hapus)"
  fi

  info "Akun panitia (superadmin)"
  read -r -p "Username: " au
  read -r -p "Nama: " an
  read -r -s -p "Password (min 12 karakter, tidak tampil): " ap; echo
  in_backend env ADMIN_USERNAME="$au" ADMIN_NAME="$an" ADMIN_PASSWORD="$ap" ADMIN_ROLE=2 \
    node dist/scripts/create-admin.js --confirm-db="$DB_NAME"

  info "Setup selesai"
  echo "Terakhir: arahkan Nginx  location /api/ { proxy_pass http://$SERVICE_IP:4000/; ... }  lalu: nginx -t && systemctl reload nginx"
}

cmd_status() {
  k get deploy,pod -l "app=$APP" -o wide
  k rollout history "deploy/$APP" | tail -5
  curl -s "http://$SERVICE_IP:4000/health" && echo
}

cmd_rollback() {
  k rollout history "deploy/$APP"
  confirm "Kembali ke versi sebelumnya?"
  k rollout undo "deploy/$APP"
  k rollout status "deploy/$APP" --timeout=5m
  BACKEND_POD=
  health
}

cmd_captcha() {
  k get secret "$APP-env" >/dev/null 2>&1 || die "secret $APP-env belum ada; jalankan dulu: $0 setup"
  echo "Buat widget di dash.cloudflare.com -> Turnstile -> Add widget (hostname = domain situs, mode Managed)."
  read -r -p "Site key: " site
  read -r -s -p "Secret key (tidak tampil): " secret; echo
  [[ -n $site && -n $secret ]] || die "site key dan secret key wajib diisi"
  # Lewat stdin supaya secret tidak muncul di daftar proses/riwayat shell.
  printf '{"stringData":{"TURNSTILE_SITE_KEY":"%s","TURNSTILE_SECRET_KEY":"%s"}}' "$site" "$secret" \
    | k patch secret "$APP-env" --type merge --patch-file /dev/stdin >/dev/null
  info "Restart bergiliran agar kunci baru terbaca"
  k rollout restart "deploy/$APP"
  k rollout status "deploy/$APP" --timeout=5m
  BACKEND_POD=
  health
  info "Captcha aktif: muncul setelah 3 kali login salah"
}

case "${1:-}" in
  setup) cmd_setup ;;
  deploy) cmd_deploy ;;
  status) cmd_status ;;
  logs) k logs -f -l "app=$APP" -c backend --prefix --tail=100 --max-log-requests=4 ;;
  rollback) cmd_rollback ;;
  captcha) cmd_captcha ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
