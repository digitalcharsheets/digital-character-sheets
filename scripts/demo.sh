#!/usr/bin/env bash
# ============================================================================
#  scripts/demo.sh — воспроизводимая демо-запись DigitalCharsheets
#
#  Что делает:
#    1. проверяет ffmpeg/ffprobe, Node, Playwright и браузеры;
#    2. собирает production-сборку (next build), если не передан --skip-build;
#    3. поднимает next start на свободном порту с временным DCS_DATA_DIR;
#    4. сеет демо-аккаунты через global-setup Playwright и записывает клипы;
#    5. при полном прогоне собирает MP4, hero-GIF и постер;
#    6. гасит сервер и удаляет временный data-dir (если не --keep).
#
#  Сырьё, state, manifest и итоговый MP4 остаются в .temp/demo (в git не
#  входит). В docs/media попадают только итоговые GIF и постер.
#
#  Использование:
#    npm run demo
#    npm run demo -- --skip-build
#    npm run demo -- --keep
#    npm run demo -- --no-assemble
#    npm run demo -- --grep "01-table"
# ============================================================================

set -Eeuo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

BUILD=1
KEEP=0
ASSEMBLE=1
PLAY_ARGS=()

usage() {
  cat << 'USAGE'
scripts/demo.sh — демо-запись DigitalCharsheets

Флаги:
  --skip-build      не собирать, использовать текущий .next/
  --keep            не удалять временный data-dir и лог сервера
  --no-assemble     только записать клипы, не собирать MP4/GIF/постер
  --grep PATTERN    запустить только подходящие клипы (сборка медиа не идёт)
  -h, --help        эта справка

Остальные аргументы уходят в `playwright test -c playwright.demo.config.ts`.
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --skip-build) BUILD=0 ;;
    --keep) KEEP=1 ;;
    --no-assemble) ASSEMBLE=0 ;;
    --grep)
      shift
      [ -n "${1:-}" ] || {
        echo "--grep требует шаблон" >&2
        exit 2
      }
      PLAY_ARGS+=("--grep" "$1")
      ASSEMBLE=0
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) PLAY_ARGS+=("$1") ;;
  esac
  shift
done

source "$APP_DIR/scripts/lib/common.sh"
source "$APP_DIR/scripts/lib/wait-http.sh"

need node "Нужен Node.js."
need npm "Нужен npm."
have ffmpeg || die "Не найден ffmpeg. Установите системный пакет (нужен для MP4/GIF)."
have ffprobe || die "Не найден ffprobe (входит в пакет ffmpeg)."
[ -d node_modules ] || die "Нет node_modules. Сначала: npm ci"
[ -x ./node_modules/.bin/playwright ] || die "Нет Playwright: npm ci"

if [ -z "${PLAYWRIGHT_BROWSERS_PATH:-}" ] && [ -d "$APP_DIR/.playwright-browsers" ]; then
  export PLAYWRIGHT_BROWSERS_PATH="$APP_DIR/.playwright-browsers"
fi

if [ -d "$APP_DIR/.chromium-deps/root/usr/lib/x86_64-linux-gnu" ]; then
  export LD_LIBRARY_PATH="$APP_DIR/.chromium-deps/root/usr/lib/x86_64-linux-gnu:$APP_DIR/.chromium-deps/root/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/dcs-demo.XXXXXX")"
DATA_DIR="$TMP_DIR/data"
SERVER_LOG="$TMP_DIR/server.log"
ARTIFACTS="${DCS_DEMO_ARTIFACTS:-$APP_DIR/.temp/demo}"
SERVER_PID=""

cleanup() {
  local code=$?
  kill_server
  if [ "$KEEP" -eq 1 ]; then
    warn "Временные файлы сохранены: $TMP_DIR"
    [ -f "$SERVER_LOG" ] && warn "Лог сервера: $SERVER_LOG"
  else
    rm -rf "$TMP_DIR"
  fi
  exit "$code"
}
trap cleanup EXIT

printf '%s%s%s\n' "$C_BOLD" "DigitalCharsheets — демо-запись" "$C_RESET"
dim "каталог проекта: $APP_DIR"
dim "node $(node -v), ffmpeg $(ffmpeg -version 2> /dev/null | head -n 1 | cut -d' ' -f3)"

rm -rf "$ARTIFACTS"
mkdir -p "$ARTIFACTS"

if [ "$BUILD" -eq 1 ]; then
  step "сборка (next build)"
  NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 \
    NODE_OPTIONS="--require $APP_DIR/scripts/lib/fs-rename-fallback.cjs ${NODE_OPTIONS:-}" \
    ./node_modules/.bin/next build
  ok "сборка готова"
else
  [ -f .next/BUILD_ID ] || die "Нет .next/BUILD_ID — запустите без --skip-build"
  step "сборка пропущена (--skip-build)"
fi

PORT="$(free_port)"
BASE_URL="http://127.0.0.1:$PORT"
mkdir -p "$DATA_DIR"

# Условия включены, как в визуальном контуре: регистрация и согласия
# проверяются на реальном роуте, а не на выключенной странице.
DEMO_CONFIG='{"legal":{"terms":{"enabled":true}},"showcase":{"presentation":true,"demo":true}}'

step "временный сервер на $BASE_URL"
DCS_DATA_DIR="$DATA_DIR" DCS_CONFIG="$DEMO_CONFIG" DCS_COOKIE_INSECURE=1 \
  NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 \
  ./node_modules/.bin/next start -H 127.0.0.1 -p "$PORT" > "$SERVER_LOG" 2>&1 &
SERVER_PID=$!

if ! wait_for_http "$BASE_URL/login" 60; then
  warn "сервер не поднялся, лог:"
  tail -n 40 "$SERVER_LOG" >&2 || true
  die "не удалось запустить next start"
fi
ok "сервер готов (pid $SERVER_PID), данные: $DATA_DIR"

export DCS_DEMO_BASE_URL="$BASE_URL"
export DCS_DEMO_STATE="$ARTIFACTS/state.json"
export DCS_DEMO_ARTIFACTS="$ARTIFACTS"

step "playwright: сценарий демо"
if [ "${#PLAY_ARGS[@]}" -gt 0 ]; then
  dim "аргументы: ${PLAY_ARGS[*]}"
fi
set +e
./node_modules/.bin/playwright test -c playwright.demo.config.ts "${PLAY_ARGS[@]}"
PLAY_EXIT=$?
set -e
if [ "$PLAY_EXIT" -ne 0 ]; then
  die "playwright завершился с кодом $PLAY_EXIT"
fi
ok "клипы записаны"

if [ "$ASSEMBLE" -eq 1 ]; then
  step "сборка медиа"
  [ -f scripts/demo/assemble.mjs ] || die "Нет scripts/demo/assemble.mjs"
  node scripts/demo/assemble.mjs
  ok "медиа готовы"
else
  dim "сборка медиа пропущена"
fi

ok "готово; сырьё и state: $ARTIFACTS"
