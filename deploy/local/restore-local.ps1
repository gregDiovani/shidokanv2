<#
.SYNOPSIS
  Coba restore backup database production ke Postgres LOKAL (Docker) di laptop Windows.

.DESCRIPTION
  Untuk mengecek isi backup atau menguji bug dengan data asli, tanpa menyentuh server.
  Data masuk ke database terpisah (default: shidokan_prodcopy), jadi database dev (shidokan_dev) tidak tertimpa.

  Langkah:
    1. Cek Docker dan container Postgres lokal menyala.
    2. Ambil dump terbaru dari VPS lewat scp (atau pakai file yang sudah ada dengan -DumpFile).
    3. Cek file dump valid (pg_restore --list) sebelum mengubah apa pun.
    4. Buat ulang database tujuan (konfirmasi dulu bila sudah ada), lalu restore.
    5. Tampilkan jumlah baris per tabel.
    6. Hapus file dump dari laptop dan container (kecuali -KeepDump), karena berisi data pribadi.

.EXAMPLE
  .\deploy\local\restore-local.ps1 -Server user@ip-vps
  .\deploy\local\restore-local.ps1 -DumpFile C:\temp\shidokan_prod_20261215-020000.dump
  .\deploy\local\restore-local.ps1 -Server user@ip-vps -KeepDump
#>
param(
  # Target SSH ke VPS, contoh: user@ip-vps. Tidak perlu bila memakai -DumpFile.
  [string]$Server,
  # File .dump yang sudah ada di laptop (lewati unduh dari VPS).
  [string]$DumpFile,
  # Nama database sumber di VPS (awalan nama file dump).
  [string]$DbName = 'shidokan_prod',
  # Database tujuan di Postgres lokal. Wajib berakhiran "copy" supaya tidak salah menimpa database dev.
  [string]$Target = 'shidokan_prodcopy',
  [string]$Container = 'shidokan-pg',
  [string]$PgUser = 'shidokan',
  [string]$BackupDir = '/srv/backups/postgres',
  # Hapus database tujuan lama tanpa bertanya.
  [switch]$Force,
  # Jangan hapus file dump di laptop setelah selesai.
  [switch]$KeepDump
)

$ErrorActionPreference = 'Stop'

function Write-Step($text) { Write-Host "== $text" -ForegroundColor Cyan }
function Stop-WithError($text) { Write-Host "GAGAL: $text" -ForegroundColor Red; exit 1 }
# Perintah native (docker/ssh/scp) tidak melempar exception di PowerShell 5.1; cek exit code manual.
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { Stop-WithError "$what (exit $LASTEXITCODE)" } }

if ($Target -notmatch 'copy$') { Stop-WithError "nama -Target harus berakhiran 'copy' (sekarang: $Target)" }
if (-not $Server -and -not $DumpFile) { Stop-WithError 'isi -Server user@ip-vps atau -DumpFile path\ke\file.dump' }

Write-Step '1/6 Cek Docker dan container Postgres'
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Stop-WithError 'docker tidak ditemukan. Install/buka Docker Desktop.' }
$running = docker ps --filter "name=^/$Container$" --format '{{.Names}}'
Assert-Ok 'docker ps'
if ($running -ne $Container) { Stop-WithError "container $Container tidak menyala. Jalankan: docker start $Container" }

$workDir = Join-Path $env:TEMP 'shidokan-restore'
New-Item -ItemType Directory -Force $workDir | Out-Null
$downloaded = $false

if ($DumpFile) {
  Write-Step "2/6 Pakai file lokal $DumpFile"
  if (-not (Test-Path $DumpFile)) { Stop-WithError "file tidak ada: $DumpFile" }
  $localDump = (Resolve-Path $DumpFile).Path
} else {
  Write-Step "2/6 Cari dump terbaru $DbName di $Server"
  $remote = ssh $Server "ls -t $BackupDir/${DbName}_[0-9]*.dump 2>/dev/null | head -1"
  Assert-Ok 'ssh ke VPS'
  $remote = "$remote".Trim()
  if (-not $remote) { Stop-WithError "tidak ada dump $DbName di $BackupDir" }
  $localDump = Join-Path $workDir (Split-Path $remote -Leaf)
  Write-Host "   Unduh $remote"
  scp "${Server}:$remote" $localDump
  Assert-Ok 'scp'
  $downloaded = $true
}
$sizeMb = [math]::Round((Get-Item $localDump).Length / 1MB, 1)
Write-Host "   File: $localDump ($sizeMb MB)"

try {
  Write-Step '3/6 Cek file dump'
  docker cp $localDump "${Container}:/tmp/restore.dump"
  Assert-Ok 'docker cp'
  docker exec $Container pg_restore --list /tmp/restore.dump | Out-Null
  Assert-Ok 'file dump rusak / bukan format pg_dump -Fc'

  Write-Step "4/6 Siapkan database $Target"
  $exists = docker exec $Container psql -U $PgUser -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname = '$Target'"
  Assert-Ok 'cek database'
  if ("$exists".Trim() -eq '1') {
    if (-not $Force) {
      $answer = Read-Host "Database $Target sudah ada dan akan DIHAPUS lalu dibuat ulang. Ketik YA untuk lanjut"
      if ($answer -ne 'YA') { Stop-WithError 'dibatalkan, tidak ada yang diubah' }
    }
    # WITH (FORCE): putuskan koneksi backend lokal yang mungkin masih memakai database ini.
    docker exec $Container psql -U $PgUser -d postgres -qc "DROP DATABASE `"$Target`" WITH (FORCE)"
    Assert-Ok 'hapus database lama'
  }
  docker exec $Container createdb -U $PgUser $Target
  Assert-Ok 'createdb'

  Write-Step '5/6 Restore'
  docker exec $Container pg_restore -U $PgUser -d $Target --no-owner --no-acl --exit-on-error /tmp/restore.dump
  Assert-Ok 'pg_restore'
  docker exec $Container psql -U $PgUser -d $Target -qc 'ANALYZE;'
  docker exec $Container psql -U $PgUser -d $Target -c "SELECT relname AS tabel, n_live_tup AS baris FROM pg_stat_user_tables ORDER BY relname;"
} finally {
  Write-Step '6/6 Bersih-bersih'
  docker exec $Container rm -f /tmp/restore.dump | Out-Null
  if ($downloaded -and -not $KeepDump) {
    Remove-Item $localDump -Force -ErrorAction SilentlyContinue
    Write-Host '   File dump di laptop dihapus (berisi data pribadi).'
  } elseif ($KeepDump) {
    Write-Host "   -KeepDump: file tetap di $localDump. Hapus bila sudah tidak dipakai." -ForegroundColor Yellow
  }
}

Write-Host ''
Write-Host "RESTORE OK -> database $Target" -ForegroundColor Green
Write-Host 'Untuk memakai data ini, ubah backend\.env:'
Write-Host "  DATABASE_URL=postgres://${PgUser}:<password>@127.0.0.1:5432/$Target"
Write-Host 'lalu jalankan ulang: npm run dev  (di folder backend)'
Write-Host 'Kembalikan ke shidokan_dev setelah selesai. Database ini berisi data pribadi peserta; hapus bila tidak dipakai:'
Write-Host "  docker exec $Container psql -U $PgUser -d postgres -c `"DROP DATABASE $Target WITH (FORCE)`""
