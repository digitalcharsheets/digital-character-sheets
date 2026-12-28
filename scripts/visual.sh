#!/usr/bin/env bash
# ============================================================================
#  scripts/visual.sh — визуальные (screenshot regression) тесты DigitalCharsheets
#
#  Что делает:
#    1. при необходимости собирает приложение (next build; при EXDEV — повтор
#       с scripts/lib/fs-rename-fallback.cjs);
#    2. поднимает production-сервер на свободном порту с ВРЕМЕННЫМ каталогом
#       данных (DCS_DATA_DIR), чтобы не трогать ./data;
#    3. наполняет его фикстурами (2 персонажа: D&D и Dark Heresy);
#    4. гоняет Playwright в проектах host (desktop/mobile/tablet) и
#       плагинов (desktop-games/mobile-games/tablet-games);
#    5. сравнивает PNG с эталонами: host — tests/visual/__screenshots__/,
#       плагин — src/games/<id>/tests/visual/__screenshots__/;
#    6. гасит сервер и удаляет временные данные.
#
#  Использование:
#    npm run test:visual                 # полный прогон (сборка + сервер)
#    npm run test:visual -- --skip-build # быстрый прогон на текущем .next
#    npm run test:visual -- --update-snapshots   # перезаписать эталоны
#    npm run test:visual -- --grep "лист D&D"    # только часть тестов
#    npm run test:visual -- --skip-build tests/visual/themes.spec.ts
#                                        # один файл
#    npm run test:visual -- --skip-build tests/visual/themes.spec.ts:70:7
#                                        # один тест по строке
#    bash scripts/visual.sh --base-url http://localhost:3000  # против живого сервера
#
#  Любой аргумент, который скрипт не знает, уходит в `playwright test` как есть
#  (--grep, --project, --last-failed, пути спек и т.д.), поэтому набор можно
#  запускать точечно. Подробности и подводные камни — bash scripts/visual.sh --help.
#
#  Код возврата: 0 — эталоны совпали, 1 — есть отличия/падения.
#  Флаги и проброс в Playwright: bash scripts/visual.sh --help
#  Связано: playwright.config.ts, tests/visual/, docs/testing.md
# ============================================================================

set -Eeuo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

# Удалённый прогон — как в predeploy.sh (docs/development.md#remote-gates).
# Перезапись эталонов остаётся локальной: PNG коммитятся, а адаптер забирает
# только отчёты, поэтому удалённая перезапись потерялась бы молча.
source "$APP_DIR/scripts/lib/remote.sh"
if DCS_REMOTE_CMD="$(dcs_remote_cmd "$APP_DIR")"; then
  DCS_REMOTE_LOCAL_ONLY=0
  for arg in "$@"; do
    case "$arg" in
      --base-url | -h | --help | --update | --update-snapshots | --update-snapshots=*)
        DCS_REMOTE_LOCAL_ONLY=1
        ;;
    esac
  done
  if [ "$DCS_REMOTE_LOCAL_ONLY" -eq 0 ]; then
    printf '→ удалённый прогон: %s\n' "$DCS_REMOTE_CMD" >&2
    exec $DCS_REMOTE_CMD bash "scripts/visual.sh" "$@"
  fi
fi

BUILD=1
BASE_URL=""
PORT=""
KEEP=0
LIST=0
INSECURE_COOKIES=0
PLAY_ARGS=()

source "$APP_DIR/scripts/lib/common.sh"
source "$APP_DIR/scripts/lib/wait-http.sh"

usage() {
  cat << EOF
${C_BOLD}visual.sh${C_RESET} — визуальные тесты DigitalCharsheets (Playwright)

${C_BOLD}Использование:${C_RESET}
  bash scripts/visual.sh [флаги] [аргументы playwright]

${C_BOLD}Флаги:${C_RESET}
  --skip-build           не собирать, использовать текущий .next/
  --build                принудительно пересобрать (по умолчанию и так собирает)
  --base-url URL         гонять против уже запущенного сервера
  -p, --port PORT        порт временного сервера (по умолчанию свободный)
  --keep                 не удалять временный каталог и лог сервера
  --insecure-cookies     тестовый сервер с DCS_COOKIE_INSECURE=1: WebKit
                         по HTTP не отправляет Secure-cookie; Chromium и
                         Firefox её отправляют, для них флаг не нужен
  -h, --help             эта справка

${C_BOLD}Проброс в Playwright:${C_RESET}
  --update-snapshots     обновить эталоны (то же: --update)
  --grep PATTERN         только тесты, чьё имя подходит под PATTERN (то же: -g)
  --grep-invert PATTERN  наоборот: исключить подходящие
  --project=NAME         проект: desktop, mobile, tablet, desktop-games,
                         mobile-games или tablet-games; флаг можно повторять.
                         desktop-webkit, desktop-firefox и mobile-webkit
                         живут в playwright.engines.config.ts и запускаются
                         через \`npm run test:webkit\`, \`test:webkit:mobile\`,
                         \`test:firefox\` или \`test:engines\`.
                         Пишите именно \`--project=NAME\`: Playwright считает
                         \`--project\` variadic и съест следующий путь к спеке.
  --last-failed          только тесты, упавшие в прошлый раз
                         (если падений не было — Playwright пишет
                         "No tests found" и возвращает код 1;
                         добавьте --pass-with-no-tests, если это не ошибка)
  --list                 показать список тестов и выйти
  --headed               показать браузер (нужен X-сервер)
  прочие аргументы уходят в \`playwright test\` как есть

${C_BOLD}Точечный прогон (без сборки и без запуска всего набора):${C_RESET}
  npm run test:visual -- --skip-build tests/visual/themes.spec.ts
  npm run test:visual -- --skip-build tests/visual/themes.spec.ts:70:7
  npm run test:visual -- --skip-build --grep "тёмная тема" --project desktop

  ВНИМАНИЕ: --grep — регулярное выражение, а не подстрока. Скобки, точки и
  плюсы экранируются: --grep "dashboard — тёмная тема \\(en\\)". Без
  экранирования "(en)" — группа, совпадений нет и Playwright пишет
  "No tests found".

${C_BOLD}Примеры:${C_RESET}
  npm run test:visual
  npm run test:visual -- --skip-build
  npm run test:visual -- --update-snapshots
  npm run test:visual -- --grep "mobile"
  npm run test:webkit
  npm run test:webkit:mobile
  npm run test:firefox
  npm run test:engines
  bash scripts/visual.sh --base-url http://127.0.0.1:3001

${C_BOLD}Где смотреть результат:${C_RESET}
  playwright-report/index.html   — HTML-отчёт с диффами
  test-results/visual/           — actual/expected/diff PNG упавших тестов
  tests/visual/__screenshots__/  — host-эталоны (коммитятся в git)
  src/games/<id>/tests/visual/__screenshots__/ — эталоны плагина (коммитятся)
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --skip-build) BUILD=0 ;;
    --build) BUILD=1 ;;
    --keep) KEEP=1 ;;
    --insecure-cookies) INSECURE_COOKIES=1 ;;
    --base-url)
      shift
      BASE_URL="${1:-}"
      [ -n "$BASE_URL" ] || die "--base-url требует URL"
      ;;
    -p | --port)
      shift
      PORT="${1:-}"
      [ -n "$PORT" ] || die "-p требует номер порта"
      ;;
    --update) PLAY_ARGS+=("--update-snapshots") ;;
    --update-snapshots) PLAY_ARGS+=("--update-snapshots") ;;
    --grep)
      shift
      [ -n "${1:-}" ] || die "--grep требует шаблон"
      PLAY_ARGS+=("--grep" "$1")
      ;;
    --list)
      LIST=1
      PLAY_ARGS+=("--list")
      ;;
    --headed) PLAY_ARGS+=("--headed") ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) PLAY_ARGS+=("$1") ;;
  esac
  shift
done

# WebKit на Linux не отправляет Secure-cookie по HTTP. Для его прогона через
# 127.0.0.1 флаг снимает Secure и __Host-; остальные гейты остаются в
# production-режиме cookie.
if [ "$INSECURE_COOKIES" -eq 1 ]; then
  export DCS_COOKIE_INSECURE=1
fi

have node || die "Не найден node. Нужен Node.js 22.12+."
have npm || die "Не найден npm."
[ -d node_modules ] || die "Нет node_modules. Сначала: npm ci"
[ -x ./node_modules/.bin/playwright ] || die "Нет Playwright. Установите: npm i -D @playwright/test && npx playwright install chromium"

# Если браузеры сложены локально (как в этом окружении), используем их.
if [ -z "${PLAYWRIGHT_BROWSERS_PATH:-}" ] && [ -d "$APP_DIR/.playwright-browsers" ]; then
  export PLAYWRIGHT_BROWSERS_PATH="$APP_DIR/.playwright-browsers"
  dim "браузеры Playwright: $PLAYWRIGHT_BROWSERS_PATH"
fi

# Минимальные образы без libnspr4/libnss3: если рядом распакован локальный
# набор зависимостей — подхватываем. На обычной машине каталога нет и этот
# блок ничего не делает.
if [ -d "$APP_DIR/.chromium-deps/root/usr/lib/x86_64-linux-gnu" ]; then
  export LD_LIBRARY_PATH="$APP_DIR/.chromium-deps/root/usr/lib/x86_64-linux-gnu:$APP_DIR/.chromium-deps/root/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  dim "локальные библиотеки Chromium: $APP_DIR/.chromium-deps"
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/dcs-visual.XXXXXX")"
DATA_DIR="$TMP_DIR/data"
SERVER_LOG="$TMP_DIR/server.log"
STATE_FILE="$TMP_DIR/visual-state.json"
LAN_BASE_URL="${DCS_VISUAL_LAN_BASE_URL:-}"
LAN_SERVER_PID=""
LAN_DATA_DIR=""
LAN_SERVER_LOG=""
# Визуальные сценарии снимают публичные /privacy и /terms, а по умолчанию
# условия выключены и /terms отдаёт 404 — axe-гейт снимал бы страницу ошибки
# вместо соглашения. Включаем их только для временного сервера прогона, не
# трогая локальный dcs.config.json.
VISUAL_CONFIG='{"instance":{"publicName":"Digital Character Sheets","publicUrl":""},"legal":{"terms":{"enabled":true}},"showcase":{"presentation":true,"demo":true}}'
SERVER_PID=""

kill_lan_server() {
  if [ -n "${LAN_SERVER_PID:-}" ] && kill -0 "$LAN_SERVER_PID" 2> /dev/null; then
    kill "$LAN_SERVER_PID" 2> /dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      kill -0 "$LAN_SERVER_PID" 2> /dev/null || break
      sleep 0.3
    done
    kill -9 "$LAN_SERVER_PID" 2> /dev/null || true
  fi
}

cleanup() {
  local code=$?
  kill_server
  kill_lan_server

  if [ "$KEEP" -eq 1 ]; then
    warn "Временные файлы сохранены: $TMP_DIR"
    [ -f "$SERVER_LOG" ] && warn "Лог сервера: $SERVER_LOG"
    [ -f "$LAN_SERVER_LOG" ] && warn "Лог LAN-сервера: $LAN_SERVER_LOG"
  else
    rm -rf "$TMP_DIR"
  fi
  exit "$code"
}
trap cleanup EXIT

printf '%s%s%s\n' "$C_BOLD" "DigitalCharsheets — визуальные тесты" "$C_RESET"
dim "каталог проекта: $APP_DIR"
dim "node $(node -v), playwright $(./node_modules/.bin/playwright --version 2> /dev/null || echo '?')"

# Внешний сервер (`--base-url`): LAN-сервер не наш, его можно только задать
# через DCS_VISUAL_LAN_BASE_URL; в обычном режиме поднимаем свой.
EXTERNAL_BASE_URL="${BASE_URL:-}"

if [ -n "$BASE_URL" ]; then
  BASE_URL="${BASE_URL%/}"
  step "0/2 сервер: используем готовый $BASE_URL"
  wait_for_http "$BASE_URL/login" 15 || die "Сервер $BASE_URL не отвечает на /login"
  ok "сервер отвечает"
else
  # deploymentId Next должен совпадать у сборки и рантайма: на force-dynamic
  # страницах (`/connect`, `/share`, `/display`) RSC-поток и чанки получают
  # `?dpl=` из deploymentId; если build видел один id (или ни одного), а
  # `next start` — другой (`DCS_GIT_COMMIT=0000000`), страница приходит с
  # серверным HTML, но не гидрируется: нет Sign In/версии в шапке/подвале,
  # нет запросов `/api/version` и `/api/auth`, ошибок в консоли нет.
  # Поэтому задаём один и тот же env и для `next build`, и для обоих
  # `next start` (а не только для старта).
  export DCS_GIT_COMMIT=0000000
  export DCS_GIT_BRANCH=visual
  export DCS_BUILD_DATE=
  export GIT_COMMIT=
  export VERCEL_GIT_COMMIT_SHA=

  if [ "$BUILD" -eq 1 ]; then
    step "1/3 сборка (next build)"
    # На overlayfs/9p next build падает на EXDEV при переносе 404/500.html;
    # scripts/lib/fs-rename-fallback.cjs подменяет rename только при EXDEV.
    NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 \
      NODE_OPTIONS="--require $APP_DIR/scripts/lib/fs-rename-fallback.cjs ${NODE_OPTIONS:-}" \
      ./node_modules/.bin/next build
    ok "сборка готова"
  else
    [ -f .next/BUILD_ID ] || die "Нет .next/BUILD_ID — сначала запустите без --skip-build"
    step "1/3 сборка пропущена (--skip-build)"
  fi

  # --skip-build безопасен только для .next с тем же deploymentId: иначе
  # динамические страницы молча не гидрируются (см. комментарий выше).
  if ! grep -q 'dpl=0000000' .next/server/app/connect/page_client-reference-manifest.js 2> /dev/null; then
    die "сборка .next не помечена dpl=0000000 — пересоберите без --skip-build (visual.sh задаёт DCS_GIT_COMMIT=0000000 для build и start)"
  fi

  PORT="${PORT:-$(free_port)}"
  BASE_URL="http://127.0.0.1:$PORT"
  mkdir -p "$DATA_DIR"

  # Фиксированный ключ ссылок: дисплейная ссылка выводится HMAC-ом из секрета,
  # поэтому без общего ключа адрес на снимке редактора менялся бы каждый
  # прогон. Для визуального сервера допустим публично известный ключ.
  export DCS_INVITE_KEY="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="

  step "2/3 временный сервер на $BASE_URL"
  # Подпись версии в снимках одинакова при каждом прогоне: build и start
  # получили один DCS_GIT_COMMIT=0000000 (см. export выше); `/api/version` в
  # тестах дополнительно подменён фикстурой на `v0.0.0-test · 0000000 test`.
  # `/connect` показывает LAN-адрес и QR; на стенде/в контейнере IP и порт
  # разные, поэтому для эталонов фиксируем один URL (override
  # DCS_CONNECT_URL — штатный способ задать адрес вручную).
  DCS_CONNECT_URL="${DCS_CONNECT_URL:-http://192.168.1.20:3000}" \
    DCS_DATA_DIR="$DATA_DIR" DCS_CONFIG="$VISUAL_CONFIG" \
    NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 \
    ./node_modules/.bin/next start -H 127.0.0.1 -p "$PORT" > "$SERVER_LOG" 2>&1 &
  SERVER_PID=$!

  if ! wait_for_http "$BASE_URL/login" 60; then
    warn "сервер не поднялся, лог:"
    tail -n 40 "$SERVER_LOG" >&2 || true
    die "не удалось запустить next start"
  fi
  ok "сервер готов (pid $SERVER_PID), данные: $DATA_DIR"
fi

export DCS_VISUAL_BASE_URL="$BASE_URL"
export DCS_VISUAL_STATE="$STATE_FILE"

# Второй сервер — только для `/connect`: в публичном HTTPS страница закрыта
# (404), а в LAN-режиме (`DCS_LAN=1`) доступна. Отдельный data-dir нужен,
# потому что один процесс на каталог; админские эталоны публичного сервера
# остаются без LAN-карточки.
if [ -n "$EXTERNAL_BASE_URL" ]; then
  # Чужой публичный сервер: LAN-сервер только если его явно дали.
  LAN_BASE_URL="${LAN_BASE_URL%/}"
elif [ -n "$LAN_BASE_URL" ]; then
  # Свой основной сервер и заранее заданный LAN-сервер (например, стенд).
  LAN_BASE_URL="${LAN_BASE_URL%/}"
else
  LAN_DATA_DIR="$TMP_DIR/lan-data"
  LAN_SERVER_LOG="$TMP_DIR/lan-server.log"
  mkdir -p "$LAN_DATA_DIR"
  LAN_PORT="$(free_port)"
  LAN_BASE_URL="http://127.0.0.1:$LAN_PORT"
  step "2b/3 LAN-сервер для /connect (DCS_LAN=1) на $LAN_BASE_URL"
  DCS_LAN=1 \
    DCS_CONNECT_URL="${DCS_CONNECT_URL:-http://192.168.1.20:3000}" \
    DCS_DATA_DIR="$LAN_DATA_DIR" DCS_CONFIG="$VISUAL_CONFIG" \
    NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 \
    ./node_modules/.bin/next start -H 127.0.0.1 -p "$LAN_PORT" > "$LAN_SERVER_LOG" 2>&1 &
  LAN_SERVER_PID=$!
  if ! wait_for_http "$LAN_BASE_URL/connect" 60; then
    warn "LAN-сервер не поднялся, лог:"
    tail -n 40 "$LAN_SERVER_LOG" >&2 || true
    die "не удалось запустить LAN-сервер для /connect"
  fi
  ok "LAN-сервер готов (pid $LAN_SERVER_PID), данные: $LAN_DATA_DIR"
fi
if [ -n "$LAN_BASE_URL" ]; then
  export DCS_VISUAL_LAN_BASE_URL="${LAN_BASE_URL%/}"
fi

# Каталог данных временного сервера: global-setup сеет в него детерминированные
# аккаунты для снимков /admin (фиксированные даты/роли/блокировки). В режиме
# --base-url сервер чужой, каталога нет — админские снимки будут пропущены.
if [ -d "$DATA_DIR" ]; then
  export DCS_VISUAL_DATA_DIR="$DATA_DIR"
fi

step "3/3 playwright"
if [ "${#PLAY_ARGS[@]}" -gt 0 ]; then
  dim "аргументы: ${PLAY_ARGS[*]}"
fi
set +e
./node_modules/.bin/playwright test ${PLAY_ARGS[@]+"${PLAY_ARGS[@]}"}
PLAY_CODE=$?
set -e

if [ "$LIST" -eq 1 ]; then
  # --list только печатает список: ни один тест не запускался, поэтому
  # «эталоны совпали» здесь было бы неправдой. Код возврата — от Playwright.
  [ "$PLAY_CODE" -eq 0 ] || warn "playwright --list завершился с кодом $PLAY_CODE"
  exit "$PLAY_CODE"
fi

if [ "$PLAY_CODE" -ne 0 ]; then
  printf '\n%s✗ Визуальные тесты не пройдены (код %s)%s\n' "$C_RED" "$PLAY_CODE" "$C_RESET"
  printf '%s  Диффы и отчёт: playwright-report/index.html, test-results/visual/%s\n' "$C_DIM" "$C_RESET"
  exit "$PLAY_CODE"
fi

printf '\n%s%s%s%s\n' "$C_GREEN" "$C_BOLD" "Визуальные тесты пройдены: эталоны совпали." "$C_RESET"
