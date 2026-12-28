#!/usr/bin/env bash
# ============================================================================
#  dcs-backup.sh — архив data-dir с ротацией и проверкой целостности
#
#  Один архив = весь каталог данных (JSON-листы, история, согласия, сессии,
#  `.session-secret` и `.totp-key`, если они лежат в data-dir). Архив и
#  sidecar SHA-256 создаются с правами 600; ротация удаляет только файлы
#  `dcs-backup-*.tar.gz` в своём каталоге.
#
#  Запуск:
#    bash scripts/dcs-backup.sh
#    bash scripts/dcs-backup.sh --data-dir /opt/dcs-prod/data --out-dir /var/backups/dcs --keep 14
#  Переменные: DCS_DATA_DIR, DCS_BACKUP_DIR, DCS_BACKUP_KEEP.
#
#  Offsite-копия — операторский шаг: скопируйте готовый архив на другой хост
#  или в объектное хранилище, не храните единственную копию на том же диске.
# ============================================================================

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
source "${DCS_LIB_DIR:-$SCRIPT_DIR}/lib/common.sh"

DATA_DIR="${DCS_DATA_DIR:-./data}"
OUT_DIR="${DCS_BACKUP_DIR:-./backups}"
KEEP="${DCS_BACKUP_KEEP:-7}"

usage() {
  cat << EOF
${C_BOLD}dcs-backup.sh${C_RESET} — архив data-dir с ротацией

Использование:
  bash scripts/dcs-backup.sh [флаги]

Флаги:
  -d, --data-dir DIR   каталог данных      (по умолчанию \$DCS_DATA_DIR или ./data)
  -o, --out-dir DIR    каталог архивов     (по умолчанию \$DCS_BACKUP_DIR или ./backups)
  -k, --keep N         сколько архивов хранить, минимум 1 (по умолчанию 7)
  -h, --help           эта справка

Переменные: DCS_DATA_DIR, DCS_BACKUP_DIR, DCS_BACKUP_KEEP.

Пример cron (ежедневно в 03:15):
  15 3 * * * cd /opt/dcs-prod && bash scripts/dcs-backup.sh \\
    --data-dir /opt/dcs-prod/data --out-dir /var/backups/dcs --keep 14
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    -d | --data-dir)
      DATA_DIR="${2:?--data-dir требует значение}"
      shift 2
      ;;
    -o | --out-dir)
      OUT_DIR="${2:?--out-dir требует значение}"
      shift 2
      ;;
    -k | --keep)
      KEEP="${2:?--keep требует значение}"
      shift 2
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      die "Неизвестный аргумент: $1 (см. --help)"
      ;;
  esac
done

[[ "$KEEP" =~ ^[0-9]+$ ]] && [ "$KEEP" -ge 1 ] || die "--keep должен быть целым числом >= 1"
[ -d "$DATA_DIR" ] || die "нет каталога данных: $DATA_DIR"

need tar "apt-get install -y tar"
need sha256sum "coreutils"

DATA_DIR="$(cd "$DATA_DIR" && pwd -P)"
mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd -P)"
chmod 700 "$OUT_DIR" 2> /dev/null || true

case "$OUT_DIR/" in
  "$DATA_DIR/"*) die "каталог архивов не должен лежать внутри data-dir" ;;
esac

LOCK="$OUT_DIR/.dcs-backup.lock"
TMP=""
mkdir "$LOCK" 2> /dev/null || die "бэкап уже идёт: $LOCK"
cleanup() {
  [ -z "$TMP" ] || rm -f "$TMP"
  rmdir "$LOCK" 2> /dev/null || true
}
trap cleanup EXIT

STAMP="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
ARCHIVE="$OUT_DIR/dcs-backup-$STAMP.tar.gz"
TMP="$ARCHIVE.partial"

step "архивирую $DATA_DIR"
tar -czf "$TMP" -C "$DATA_DIR" .
tar -tzf "$TMP" > /dev/null || die "архив не читается: $TMP"
mv "$TMP" "$ARCHIVE"
TMP=""
chmod 600 "$ARCHIVE"

(cd "$OUT_DIR" && sha256sum "$(basename "$ARCHIVE")" > "$(basename "$ARCHIVE").sha256")
chmod 600 "$ARCHIVE.sha256"

USERS=0
SHEETS=0
PARTIES=0
if [ -d "$DATA_DIR/users" ]; then
  USERS="$(find "$DATA_DIR/users" -mindepth 1 -maxdepth 1 -type d | wc -l)"
  SHEETS="$(find "$DATA_DIR/users" -type f -path '*/characters/*.json' | wc -l)"
fi
# Столы живут вне users/; их число в отчёте доказывает, что архив не только
# про листы. Восстановление проверяет scripts/dcs-restore-test.sh.
if [ -d "$DATA_DIR/parties" ]; then
  PARTIES="$(find "$DATA_DIR/parties" -mindepth 1 -maxdepth 1 -type d | wc -l)"
fi
SIZE="$(du -h "$ARCHIVE" | awk '{print $1}')"

# Ротация: только свои архивы, самые новые KEEP штук. Sidecar удаляем вместе
# с архивом; чужие файлы в каталоге не трогаем.
mapfile -t OLD < <(
  find "$OUT_DIR" -maxdepth 1 -type f -name 'dcs-backup-*.tar.gz' -printf '%T@ %p\n' \
    | sort -rn \
    | tail -n +$((KEEP + 1)) \
    | cut -d' ' -f2-
)
for file in "${OLD[@]:-}"; do
  [ -n "$file" ] || continue
  rm -f "$file" "$file.sha256"
done

ok "архив: $ARCHIVE ($SIZE)"
ok "пользователей: $USERS, листов: $SHEETS, столов: $PARTIES, храню: $KEEP"
dim "  checksum: $ARCHIVE.sha256"
