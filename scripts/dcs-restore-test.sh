#!/usr/bin/env bash
# ============================================================================
#  dcs-restore-test.sh — проверка восстановления архива dcs-backup
#
#  Распаковывает архив во временный data-dir, поднимает production-сервер на
#  свободном порту и проверяет /api/health. Реальный data-dir не трогается.
#  Требуется собранный `.next` (npm run build), curl и Linux (`setsid`).
#
#  Запуск:
#    bash scripts/dcs-restore-test.sh --backup /var/backups/dcs/dcs-backup-....tar.gz
#    bash scripts/dcs-restore-test.sh --backup ./backups/... --port 33123
# ============================================================================

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd -P)"
source "${DCS_LIB_DIR:-$SCRIPT_DIR}/lib/common.sh"

BACKUP=""
PORT="${DCS_RESTORE_PORT:-}"

usage() {
  cat <<EOF
${C_BOLD}dcs-restore-test.sh${C_RESET} — восстановление архива во временный data-dir

Использование:
  bash scripts/dcs-restore-test.sh --backup FILE [--port PORT]

Флаги:
  -b, --backup FILE   архив dcs-backup-*.tar.gz (обязателен)
  -p, --port PORT     порт тестового сервера (по умолчанию случайный)
  -h, --help          эта справка

Проверяет: tar читается, сервер стартует, /api/health отвечает 200.
Реальный data-dir и каталог архивов не изменяются.
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    -b|--backup)
      BACKUP="${2:?--backup требует значение}"; shift 2 ;;
    -p|--port)
      PORT="${2:?--port требует значение}"; shift 2 ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      die "Неизвестный аргумент: $1 (см. --help)" ;;
  esac
done

[ -n "$BACKUP" ] || die "укажите --backup FILE"
[ -f "$BACKUP" ] || die "нет архива: $BACKUP"
[ -f "$APP_DIR/.next/BUILD_ID" ] || die "нет .next: сначала npm run build"
need tar "apt-get install -y tar"
need curl "apt-get install -y curl"
need setsid "util-linux"
need npm "Node.js >= 22.12"

if [ -z "$PORT" ]; then
  PORT=$((33000 + RANDOM % 2000))
fi
[[ "$PORT" =~ ^[0-9]+$ ]] || die "--port должен быть числом"

RESTORE_DIR="$(mktemp -d)"
LOG="$(mktemp)"
SERVER_PID=""

cleanup() {
  if [ -n "$SERVER_PID" ]; then
    kill -- -"$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  rm -rf "$RESTORE_DIR" "$LOG"
}
trap cleanup EXIT

step "распаковываю $BACKUP"
tar -xzf "$BACKUP" -C "$RESTORE_DIR"
tar -tzf "$BACKUP" >/dev/null || die "архив не читается"

USERS=0
SHEETS=0
if [ -d "$RESTORE_DIR/users" ]; then
  USERS="$(find "$RESTORE_DIR/users" -mindepth 1 -maxdepth 1 -type d | wc -l)"
  SHEETS="$(find "$RESTORE_DIR/users" -type f -path '*/characters/*.json' | wc -l)"
fi
ok "распаковано: пользователей $USERS, листов $SHEETS"

step "запускаю сервер на 127.0.0.1:$PORT"
cd "$APP_DIR"
setsid env -u DCS_CONFIG -u DCS_CONFIG_PATH \
  DCS_DATA_DIR="$RESTORE_DIR" \
  DCS_SESSION_SECRET="restore-test-$(date -u +%s)-0123456789abcdef" \
  HOSTNAME=127.0.0.1 \
  PORT="$PORT" \
  npm start -- -H 127.0.0.1 -p "$PORT" >"$LOG" 2>&1 &
SERVER_PID=$!

HEALTH=""
for _ in $(seq 1 30); do
  if HEALTH="$(curl -fsS -m 2 "http://127.0.0.1:$PORT/api/health" 2>/dev/null)"; then
    break
  fi
  sleep 1
done

if ! printf '%s' "$HEALTH" | grep -q '"status":"ok"'; then
  tail -20 "$LOG" >&2 || true
  die "health не ответил 200/ok за 30 с"
fi

ok "health: 200, status=ok"
printf '%s\n' "$HEALTH"
dim "  данные: $RESTORE_DIR (удалён после проверки)"
