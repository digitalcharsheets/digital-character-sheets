#!/usr/bin/env bash
# ============================================================================
#  scripts/predeploy.sh — проверки перед разворачиванием DigitalCharsheets
#
#  Прогоняет всё, что имеет смысл проверить ДО деплоя, на этой же машине:
#
#    1/9 lockfile  — npm ci --dry-run: package.json и package-lock.json собраны
#                    одной версией npm (иначе установка на сервере падает)
#    2/9 строки    — scripts/check-eol.mjs: LF в индексе и рабочем дереве.
#                    CRLF в рабочем дереве `git status` не видит (git
#                    нормализует при чтении), но GitHub Desktop показывает на
#                    нём жёлтую плашку; Prettier такие файлы не переписывает
#    3/9 формат    — prettier --check . (TS/JS/JSON/CSS/HTML/YAML/Markdown, shell,
#                    nginx, INI/systemd), clang-format (C++), @nsis/dent (NSIS)
#                    и pwsh-formatter (PowerShell): стиль, порядок импортов и
#                    нормализация без изменения семантики
#    4/9 линт      — eslint .: hooks, async, React/Next-правила
#                    (next/core-web-vitals + next/typescript), границы
#                    импортов плагинов (check-boundaries.mjs), чистота ядра и
#                    импорты ядра (check-core-purity.mjs, check-core-imports.mjs),
#                    ShellCheck для .sh (если установлен), PowerShell-правила
#                    высокого риска, makensis для NSIS, windres для .rc (если
#                    есть MinGW), systemd-analyze для unit-файлов, генерация реестра/словарей
#                    из манифестов (registry.generated.ts и др. в git не
#                    хранятся), сверка docs/meta.json с картой docs/README.md
#                    (meta.mjs --check), сверка CHANGELOG.md (changelog.mjs
#                    --check) и стандарт раскладки плагинов (check-layout.mjs)
#    5/9 typecheck — tsc --noEmit отдельным шагом: падение видно до сборки и не
#                    тонет в выводе next build
#    6/9 мёртвый код — scripts/quality/check-dead-code.mjs: экспорты без ссылок
#                    и файлы без импортёров; дубли — check-duplicates.mjs
#                    (jscpd, allowlist и порог не хуже baseline)
#    7/9 unit      — vitest: авторизация, файловое хранилище, экспорт/импорт,
#                    API-роуты (без сети, на временном каталоге данных)
#    8/9 build     — next build (NODE_ENV=production); при EXDEV — повтор с
#                    scripts/lib/fs-rename-fallback.cjs, затем проверка того, что
#                    .next/server/pages/500.html и маршрут 404 на месте
#    9/9 smoke     — поднимает `next start` на свободном порту с ВРЕМЕННЫМ
#                    каталогом данных (DCS_DATA_DIR), гоняет по HTTP
#                    scripts/smoke.mjs и гасит сервер
#
#  Реальные ./data, запущенные серверы и открытые порты не затрагиваются.
#
#  Использование:
#    bash scripts/predeploy.sh                  # полный прогон
#    bash scripts/predeploy.sh --skip-build     # без шага 8/9, использовать готовый .next
#    bash scripts/predeploy.sh --skip-smoke     # без шага 9/9
#    bash scripts/predeploy.sh --base-url http://localhost:3001   # только smoke по стенду
#    bash scripts/predeploy.sh --keep           # сохранить временные данные и лог сервера
#
#  Флаги и сценарии: bash scripts/predeploy.sh --help
#  Код возврата: 0 — можно деплоить, 1 — есть падения.
#  Связано: scripts/check-eol.mjs, scripts/smoke.mjs,
#           scripts/lib/fs-rename-fallback.cjs, tests/, docs/testing.md
# ============================================================================

set -Eeuo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

# Удалённый прогон: приложение не знает, куда уходит работа. Адаптер приходит
# из DCS_REMOTE_CMD или из локального `.dcs-remote` (scripts/lib/remote.sh),
# получает команду (bash + путь к скрипту) и аргументы, сам доставляет
# дерево и возвращает отчёты. --help и --base-url остаются локальными: справка не
# зависит от сервера, а адрес из --base-url задан с этой машины.
source "$APP_DIR/scripts/lib/remote.sh"
if DCS_REMOTE_CMD="$(dcs_remote_cmd "$APP_DIR")"; then
  DCS_REMOTE_LOCAL_ONLY=0
  for arg in "$@"; do
    case "$arg" in
      --base-url | -h | --help) DCS_REMOTE_LOCAL_ONLY=1 ;;
    esac
  done
  if [ "$DCS_REMOTE_LOCAL_ONLY" -eq 0 ]; then
    printf '→ удалённый прогон: %s\n' "$DCS_REMOTE_CMD" >&2
    exec $DCS_REMOTE_CMD bash "scripts/predeploy.sh" "$@"
  fi
fi

# Полный лог прогона сохраняем даже при падении: сообщение «см. вывод выше»
# бесполезно после закрытия терминала (этап 7).
VERIFY_LOG_DIR="${DCS_VERIFY_LOG_DIR:-$APP_DIR/test-results/verify}"
mkdir -p "$VERIFY_LOG_DIR"
VERIFY_LOG="$VERIFY_LOG_DIR/verify-$(date +%Y%m%dT%H%M%S).log"
# Оставляем 10 последних прогонов.
ls -1t "$VERIFY_LOG_DIR"/verify-*.log 2> /dev/null | tail -n +11 | xargs -r rm -f || true
exec > >(tee -a "$VERIFY_LOG") 2>&1
echo "лог verify: $VERIFY_LOG"

SKIP_BUILD=0
SKIP_UNIT=0
SKIP_SMOKE=0
KEEP=0
PORT=""
BASE_URL=""

# ── общий вывод и ожидание HTTP ─────────────────────────────────────────────
source "$APP_DIR/scripts/lib/common.sh"
source "$APP_DIR/scripts/lib/wait-http.sh"

usage() {
  cat << EOF
${C_BOLD}predeploy.sh${C_RESET} — проверки перед деплоем DigitalCharsheets

${C_BOLD}Использование:${C_RESET}
  bash scripts/predeploy.sh [флаги]

${C_BOLD}Флаги:${C_RESET}
  --skip-build        не выполнять next build (нужен готовый .next/)
  --skip-unit         не выполнять vitest
  --skip-smoke        не поднимать сервер и не выполнять smoke-тест
  --base-url URL      только smoke-тест против УЖЕ запущенного сервера
  -p, --port PORT     порт для временного сервера (по умолчанию свободный)
  --keep              сохранить временный каталог данных и лог сервера
  -h, --help          эта справка

${C_BOLD}Типичные сценарии:${C_RESET}
  bash scripts/predeploy.sh                                   # перед прод-деплоем
  bash scripts/predeploy.sh --skip-build                      # быстрая перепроверка
  bash scripts/predeploy.sh --base-url http://localhost:3001  # проверить дев-стенд
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --skip-build) SKIP_BUILD=1 ;;
    --skip-unit) SKIP_UNIT=1 ;;
    --skip-smoke) SKIP_SMOKE=1 ;;
    --keep) KEEP=1 ;;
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
    -h | --help)
      usage
      exit 0
      ;;
    *) die "Неизвестный флаг: $1 (см. --help)" ;;
  esac
  shift
done

# ── утилиты ─────────────────────────────────────────────────────────────────
have node || die "Не найден node. Нужен Node.js 22.12+ (проверено на 24)."
have npm || die "Не найден npm."

bin() {
  # Локальный бинарник из node_modules, без npx и сетевых запросов.
  local name="$1"
  if [ -x "./node_modules/.bin/$name" ]; then
    echo "./node_modules/.bin/$name"
  else
    echo "$name"
  fi
}

TSC="$(bin tsc)"
VITEST="$(bin vitest)"
KNIP="$(bin knip)"
NEXT="$(bin next)"
PRETTIER="$(bin prettier)"
ESLINT="$(bin eslint)"

TMP_DIRS=()
SERVER_PID=""
SERVER_LOG=""

cleanup() {
  local code=$?
  kill_server

  if [ "$KEEP" -eq 1 ]; then
    if [ -n "$SERVER_LOG" ] && [ -f "$SERVER_LOG" ]; then
      warn "Лог сервера сохранён: $SERVER_LOG"
    fi
  else
    for dir in "${TMP_DIRS[@]:-}"; do
      [ -n "$dir" ] && rm -rf "$dir"
    done
  fi

  exit "$code"
}
trap cleanup EXIT

# ── 0. окружение ────────────────────────────────────────────────────────────
printf '%s%s%s\n' "$C_BOLD" "DigitalCharsheets — проверки перед деплоем" "$C_RESET"
dim "каталог проекта: $APP_DIR"
dim "node $(node -v), npm $(npm -v)"

if [ ! -d node_modules ]; then
  die "Нет node_modules. Сначала: npm ci"
fi

if [ -n "$BASE_URL" ]; then
  # Режим «проверить уже запущенный сервер».
  SKIP_BUILD=1
  SKIP_UNIT=0
  step "smoke: $BASE_URL"
  node scripts/smoke.mjs --base-url "$BASE_URL" || die "Smoke-тест не пройден: $BASE_URL"
  ok "smoke-тест пройден"
  printf '\n%s%s%s%s\n' "$C_GREEN" "$C_BOLD" "Сервер $BASE_URL отвечает корректно." "$C_RESET"
  exit 0
fi

# ── 1. lockfile ─────────────────────────────────────────────────────────────
# `npm ci` на сервере падает, если lock собран другим мажором npm (например,
# локально npm 11, на сервере npm 10) — проверяем это здесь, а не на деплое.
step "1/9 lockfile (npm ci --dry-run, npm $(npm -v))"
NPM_CI_LOG="$(mktemp "${TMPDIR:-/tmp}/dcs-predeploy-npmci-XXXXXX")"
[ "$KEEP" -eq 1 ] || TMP_DIRS+=("$NPM_CI_LOG")
if ! npm ci --dry-run --no-audit --no-fund > "$NPM_CI_LOG" 2>&1; then
  tail -n 20 "$NPM_CI_LOG"
  die "package.json и package-lock.json рассинхронизированы (npm $(npm -v)).
Похоже, lock собран другой мажорной версией npm. Исправление:
  npm install --package-lock-only --no-audit --no-fund   # и закоммитить package-lock.json
Для повторяемости зафиксируйте версию npm (packageManager или Volta/.nvmrc)."
fi
ok "lockfile в синхроне"

# ── 2. переводы строк ───────────────────────────────────────────────────────
# `git status` CRLF не показывает: git нормализует содержимое при чтении, а
# checkout на Windows оставляет файлы с CRLF — GitHub Desktop рисует на них
# жёлтую плашку «Git is configured to convert them to LF». `npm run format`
# такие файлы не лечит: служебные `.nvmrc`/`.gitattributes`/`.editorconfig`
# исключены из Prettier, поэтому проверка отдельная и блокирующая.
step "2/9 переводы строк (scripts/check-eol.mjs)"
node scripts/check-eol.mjs \
  || die "Переводы строк не LF (см. вывод выше). Рабочее дерево: npm run eol:fix; индекс: git add --renormalize . и коммит"
ok "переводы строк LF"

# ── 3. формат ───────────────────────────────────────────────────────────────
# Аналог `black --check`: стиль, Markdown и порядок импортов не должны
# «уплывать» между прогонами. Падает быстро (< 5 c) и не требует сети.
[ -x ./node_modules/.bin/prettier ] || die "Нет prettier в node_modules. Установите dev-зависимости: npm ci"
step "3/9 формат (prettier + clang-format + NSIS + PowerShell)"
"$PRETTIER" --check . || die "Формат нарушен. Запустите: npm run format (или npm run format:check — посмотреть список)"
node scripts/quality/format-wintray.mjs --check || die "Формат C++ нарушен. Запустите: npm run format:cpp (или npm run format)"
node scripts/quality/format-nsis.mjs --check || die "Формат NSIS нарушен. Запустите: npm run format:nsis (или npm run format)"
node scripts/quality/format-pwsh.mjs --check || die "Формат PowerShell нарушен. Запустите: npm run format:pwsh (или npm run format)"
ok "формат соблюдён"

# ── 4. линт ─────────────────────────────────────────────────────────────────
# Ошибки ESLint — блокер. Предупреждения (известные exhaustive-deps и
# неиспользуемые переменные) печатаются, но деплой не останавливают.
[ -x ./node_modules/.bin/eslint ] || die "Нет eslint в node_modules. Установите dev-зависимости: npm ci"
step "4/9 линт (eslint . + shellcheck + PowerShell + native units)"
"$ESLINT" . || die "ESLint нашёл ошибки (см. вывод выше)"
node scripts/quality/lint-shell.mjs || die "ShellCheck нашёл замечания"
node scripts/quality/lint-pwsh.mjs || die "PowerShell-линтер нашёл замечания"
node scripts/quality/check-nsis.mjs || die "makensis не принял NSIS-скрипт"
node scripts/quality/check-wintray-rc.mjs || die "windres не принял .rc"
node scripts/quality/check-systemd-units.mjs || die "systemd-analyze не принял unit-файлы"
ok "линт без ошибок"

# Границы импортов плагинов: ESLint их не видит, ему не важен путь модуля.
# Храповик (scripts/plugins/boundaries.json) падает и на новой зависимости
# плагина от ядра, и на неубранной записи после сокращения долга.
step "4/9 границы плагинов (scripts/plugins/check-boundaries.mjs)"
node scripts/plugins/check-boundaries.mjs \
  || die "Нарушены границы импортов плагинов (см. вывод выше; правила — scripts/plugins/boundaries.json)"
ok "границы плагинов соблюдены"

# Игровые знания в ядре: имена игр и их поля. Правило «ядро не знает игр»
# проверялось только grep'ом по именам, поэтому поля просачивались незаметно.
step "4/9 чистота ядра (scripts/plugins/check-core-purity.mjs)"
node scripts/plugins/check-core-purity.mjs \
  || die "В ядре появились игровые имена/поля (см. вывод; исключения — scripts/plugins/check-core-purity.mjs#ALLOWLIST)"
ok "ядро без игровых знаний"

# Ядро не импортирует папки игр: purity ищет имена и поля, boundaries смотрит
# только файлы плагинов, поэтому обратное направление проверяется отдельно.
# Импорт «ядро → игра» возвращал бы ту зависимость, ради устранения которой
# слои разделены.
step "4/9 импорты ядра (scripts/plugins/check-core-imports.mjs)"
node scripts/plugins/check-core-imports.mjs \
  || die "Ядро импортирует папки игр (см. вывод выше; контракт — docs/game-modules.md § Import boundaries)"
ok "ядро импортирует только контракт игр"

# Границы систем проекта: kernel/scene/display/parties/api-contract. Плагины
# проверяются выше; у остальных систем направления импортов не видел никто, а
# hot-spot рос молча. Легаси-нарушения и потолки строк — только в allowlist и
# budgets с причиной и сроком; храповик не даёт списку расти.
step "4/9 границы систем (scripts/systems/check.mjs)"
node scripts/systems/check.mjs \
  || die "Нарушены границы систем или бюджеты файлов (см. вывод; правила — scripts/systems/systems.json, долг — allowlist.json)"
node scripts/systems/check.mjs --json > /dev/null \
  || die "systems:check --json упал: JSON-режим для CI должен работать"
ok "границы систем и бюджеты файлов соблюдены"

# Реестр, словари и семейства игр генерируются из манифестов и не хранятся в
# git: чистая копия иначе не пройдёт typecheck и unit. Генерируем, а не
# сверяем: сверять нечего, файла в индексе нет. Идемпотентно (~1 с).
step "4/9 генерация реестра и словарей (scripts/plugins/generate.mjs)"
node scripts/plugins/generate.mjs \
  || die "Генерация реестра плагинов упала (см. вывод; манифест или скрипт)"
ok "реестр, словари и семейства собраны из манифестов"

# Иконки вкладок: реестр `favicons.generated.ts` в git не хранится, поэтому
# генерируем, а не сверяем — как registry.generated.ts выше. Перерисовка
# заодно гарантирует, что PNG в git совпадают с SVG-мастерами: если растр
# отстал, шаг обновит его, и деплой пойдёт с правильными иконками.
step "4/9 иконки вкладок (scripts/icons/build.mjs)"
node scripts/icons/build.mjs \
  || die "Сборка иконок упала (см. вывод; npm run icons:build)"
ok "иконки собраны из SVG-мастеров"

# Порядок страниц /docs выводится из карты docs/README.md, а docs/meta.json
# коммитится. Здесь сверяем, а не перезаписываем: автогенерация молча
# замаскировала бы рассинхрон, который ревью должен увидеть.
step "4/9 карта документации (scripts/docs/meta.mjs --check)"
node scripts/docs/meta.mjs --check \
  || die "docs/meta.json расходится с картой docs/README.md (запустите npm run docs:generate)"
ok "карта документации и meta.json в синхроне"

# CHANGELOG: формат заголовков, секция текущей версии из package.json и
# относительные ссылки. Релизный workflow всё равно вырезает секцию тега, но
# гейт должен ловить пропавшую секцию или битую ссылку до пуша.
step "4/9 CHANGELOG (scripts/changelog.mjs --check)"
node scripts/changelog.mjs --check \
  || die "CHANGELOG.md не прошёл проверку (см. вывод; генератор — scripts/changelog.mjs)"
ok "CHANGELOG.md в порядке"

# Каталог кита генерится из реестра примитивов: страница не должна расходиться
# с кодом, иначе описание размеров и allowance-ов снова станет ручным.
step "4/9 каталог кита (scripts/ui/kit-doc.mjs --check)"
node --no-warnings scripts/ui/kit-doc.mjs --check \
  || die "docs/ui-kit.md расходится с kit.registry.ts (запустите npm run ui:kit)"
ok "каталог кита и реестр в синхроне"

# Раскладка тестов: лимит 400 строк на файл в tests/unit и запрет тестов одной
# редакции в хосте (их место — src/games/<id>/tests/unit).
step "4/9 раскладка тестов (scripts/tests/check-test-layout.mjs)"
node scripts/tests/check-test-layout.mjs \
  || die "Нарушена раскладка тестов (см. вывод выше; правила — scripts/tests/check-test-layout.mjs)"
ok "раскладка тестов соблюдена"

# Стандарт папки плагина: обязательный скелет, имена тестов по теме, визуальные
# фикстуры и иконка. Имена игр гейт не знает — список читается из plugin.json.
step "4/9 раскладка плагинов (scripts/plugins/check-layout.mjs)"
node scripts/plugins/check-layout.mjs \
  || die "Плагин не соответствует стандарту раскладки (см. вывод; docs/plugin-layout.md)"
ok "плагины по стандарту раскладки"

# Книжный текст, который вырезали из поставки, не должен вернуться. Список
# маркеров приватный: без DCS_LEGAL_MARKERS шаг пропускается (CI без секретов).
step "4/9 юридический скан (scripts/legal/scan.mjs)"
node scripts/legal/scan.mjs \
  || die "Найден книжный текст из приватного списка маркеров (см. вывод)"
ok "книжного текста в отслеживаемых файлах нет"

# Похожесть ловит то, чего не знают маркеры: перепечатку с заменой слов и
# склейкой абзацев. Корпус и индекс живут вне репозитория — без
# DCS_LEGAL_SHINGLES шаг пропускается, как и маркерный скан.
step "4/9 похожесть на приватный корпус (scripts/legal/shingles.mjs)"
node scripts/legal/shingles.mjs check \
  || die "Текст похож на приватный книжный корпус (см. вывод)"
ok "совпадений с приватным корпусом нет"

# Лицензии зависимостей: allowlist и актуальность THIRD-PARTY-NOTICES.md.
# Новый пакет с GPL/AGPL или неизвестной лицензией валит шаг до сборки.
step "4/9 лицензии зависимостей (scripts/quality/check-licenses.mjs)"
node scripts/quality/check-licenses.mjs \
  || die "Лицензии зависимостей вне политики или notices устарел (см. вывод)"
ok "лицензии зависимостей в политике"

# ── 5. typecheck ────────────────────────────────────────────────────────────
# `next-env.d.ts` и `.next/types` создаются `next dev/build`, а не `npm ci`.
# В чистом клоне (CI) без них tsc не видит импорты `.png`; typegen дешёвый и
# не запускает сборку.
step "5/9 next typegen (next-env.d.ts)"
./node_modules/.bin/next typegen > /dev/null \
  || die "next typegen упал: tsc не увидит типы Next"
ok "типы Next сгенерированы"

step "5/9 typecheck ($TSC --noEmit)"
"$TSC" --noEmit || die "TypeScript-ошибки. Почините их или запустите с --skip-unit? (см. вывод выше)"
ok "типы сходятся"

# ── 6. мёртвый код ──────────────────────────────────────────────────────────
# ESLint видит только локальные символы, tsc не включает noUnusedLocals, а
# экспорты и файлы не проверяет никто: так и дожили до 0.16.1
# export-import-dialog.tsx, схемы DH2 и синхронный hashRecoveryPhrase.
# Исключения и храповики — в scripts/quality/check-dead-code.mjs.
step "6/9 мёртвый код (scripts/quality/check-dead-code.mjs)"
node scripts/quality/check-dead-code.mjs \
  || die "Найден мёртвый код (см. вывод; удалить или внести в allowlist с reason)"
ok "мёртвого кода вне allowlist нет"

step "6/9 дублирование (scripts/quality/check-duplicates.mjs)"
node scripts/quality/check-duplicates.mjs \
  || die "Дублирование выросло сверх baseline (см. вывод; разберите клон)"
ok "дублирование в пределах baseline"

# Пакеты, которые никто не импортирует, не видны ни ESLint, ни tsc: они просто
# лежат в node_modules и попадают в поставку. knip читает импорты и package.json,
# а его исключения объяснены в knip.jsonc. Ассеты и CSS проверяет отдельный
# обход: deadcode работает только по TypeScript.
step "6/9 неиспользуемые зависимости (knip)"
"$KNIP" \
  || die "Появились неиспользуемые/необъявленные зависимости или бинарники (см. вывод; knip.jsonc)"
ok "зависимости востребованы и объявлены"

step "6/9 мёртвые ассеты и CSS (scripts/quality/check-assets.mjs)"
node scripts/quality/check-assets.mjs \
  || die "Мёртвый ассет или CSS-селектор (см. вывод; scripts/quality/asset-allowlist.json)"
ok "ассеты и CSS используются"

# Весь рантайм пишет только через storage: writeJsonAtomic/writeTextAtomic,
# appendText (журналы), writeSecretFile(Sync) (секреты), movePath/copyPath
# (перемещения и копии). Allowlist пуст; прямой writeFile/rename/cp/open('a')
# из домена запрещён.
step "6/9 сырые записи JSON/текста (scripts/quality/check-raw-writes.mjs)"
node scripts/quality/check-raw-writes.mjs \
  || die "Сырая запись JSON/текста вне storage (см. вывод; используйте writeJsonAtomic/writeTextAtomic/appendText/writeSecretFile/movePath/copyPath)"
ok "сырых записей вне storage нет"

# ── 7. unit-тесты ───────────────────────────────────────────────────────────
if [ "$SKIP_UNIT" -eq 0 ]; then
  step "7/9 unit-тесты ($VITEST run)"
  "$VITEST" run || die "Юнит-тесты упали (см. вывод выше)"
  ok "юнит-тесты зелёные"
else
  warn "7/9 unit-тесты пропущены (--skip-unit)"
fi

# ── 8. сборка ───────────────────────────────────────────────────────────────
if [ "$SKIP_BUILD" -eq 0 ]; then
  step "8/9 сборка (npm run build)"

  BUILD_LOG="$(mktemp "${TMPDIR:-/tmp}/dcs-predeploy-build-XXXXXX")"
  [ "$KEEP" -eq 1 ] || TMP_DIRS+=("$BUILD_LOG")

  if NODE_ENV=production npm run build > "$BUILD_LOG" 2>&1; then
    tail -n 5 "$BUILD_LOG"
    ok "сборка прошла, .next/BUILD_ID обновлён"
  elif grep -q "EXDEV" "$BUILD_LOG"; then
    warn "next build упал на EXDEV (ФС не умеет rename между каталогами) — повторяю с обходом"
    dim "  scripts/lib/fs-rename-fallback.cjs подменяет только rename с ошибкой EXDEV"
    if NODE_ENV=production \
      NODE_OPTIONS="--require $APP_DIR/scripts/lib/fs-rename-fallback.cjs" \
      npm run build >> "$BUILD_LOG" 2>&1; then
      ok "сборка прошла (с обходом EXDEV — это не влияет на рантайм)"
    else
      printf '\n%s── последние строки сборки ──%s\n' "$C_DIM" "$C_RESET" >&2
      tail -n 40 "$BUILD_LOG" >&2 || true
      die "Сборка упала и с обходом EXDEV (полный лог: $BUILD_LOG)"
    fi
  else
    printf '\n%s── последние строки сборки ──%s\n' "$C_DIM" "$C_RESET" >&2
    tail -n 40 "$BUILD_LOG" >&2 || true
    die "Сборка упала (полный лог: $BUILD_LOG). Проверьте доступ к fonts.googleapis.com (next/font) и ошибки выше"
  fi
else
  [ -f .next/BUILD_ID ] || die "Нет .next/BUILD_ID, а сборка пропущена. Запустите npm run build или уберите --skip-build"
  warn "8/9 сборка пропущена (--skip-build), используем .next от $(date -r .next/BUILD_ID '+%Y-%m-%d %H:%M' 2> /dev/null || echo 'неизвестно когда')"
fi

# Контракт EXDEV-обхода (§5.2): next build обязан оставить страницы ошибок на
# месте. Если их нет — последний перенос не состоялся, и проверять дальше
# (смоук на живом сервере) нет смысла. Проверяем результат, а не механизм:
# если будущая версия Next перестанет переносить эти файлы, чек упадёт и
# напомнит, что шим scripts/lib/fs-rename-fallback.cjs больше не нужен.
#
# `pages/404.html` появляется только вместе с пререндеренными страницами: при
# полностью динамическом рендере (язык из cookie читает root layout) Next
# отдаёт 404 маршрутом `/_not-found`, а не готовым файлом. Поэтому 404
# проверяется по артефакту маршрута, а перенос через rename — по 500.html.
[ -s ".next/server/pages/500.html" ] \
  || die "Нет .next/server/pages/500.html — сборка не доехала до конца (EXDEV? см. _RUN_INSTRUCTIONS.md, раздел «EXDEV при next build» и docs/data-storage.md)"
if [ -s ".next/server/pages/404.html" ]; then
  ok "артефакты .next/server/pages/{404,500}.html на месте"
elif [ -s ".next/server/app/_not-found/page.js" ]; then
  ok "артефакты страниц ошибок на месте (404 — маршрутом /_not-found, 500.html перенесён)"
else
  die "Нет страницы 404: ни .next/server/pages/404.html, ни маршрута .next/server/app/_not-found — сборка неполная"
fi

# ── 9. smoke-тест на временном сервере ──────────────────────────────────────
if [ "$SKIP_SMOKE" -eq 1 ]; then
  warn "9/9 smoke-тест пропущен (--skip-smoke)"
else
  step "9/9 smoke: next start + HTTP-проверки"

  [ -n "$PORT" ] || PORT="$(free_port)"
  [ -n "$PORT" ] || die "Не удалось выбрать свободный порт"

  TMP_DATA="$(mktemp -d "${TMPDIR:-/tmp}/dcs-predeploy-data-XXXXXX")"
  TMP_DIRS+=("$TMP_DATA")
  SERVER_LOG="$(mktemp "${TMPDIR:-/tmp}/dcs-predeploy-log-XXXXXX")"
  [ "$KEEP" -eq 1 ] || TMP_DIRS+=("$SERVER_LOG")

  dim "временный каталог данных: $TMP_DATA"
  dim "порт: $PORT, лог: $SERVER_LOG"

  env DCS_DATA_DIR="$TMP_DATA" PORT="$PORT" "$NEXT" start -H 127.0.0.1 -p "$PORT" > "$SERVER_LOG" 2>&1 &
  SERVER_PID=$!

  if ! wait_for_http "http://127.0.0.1:$PORT/login" 90; then
    printf '\n%s── лог сервера ──%s\n' "$C_DIM" "$C_RESET" >&2
    tail -n 40 "$SERVER_LOG" >&2 || true
    die "Сервер не поднялся на порту $PORT за 90 с"
  fi
  ok "сервер отвечает на http://127.0.0.1:$PORT"

  node scripts/smoke.mjs --base-url "http://127.0.0.1:$PORT" --data-dir "$TMP_DATA" \
    || die "Smoke-тест не пройден (лог сервера: $SERVER_LOG)"

  ok "smoke-тест пройден"
fi

printf '\n%s%s%s%s\n' "$C_GREEN" "$C_BOLD" "Всё зелёное — можно деплоить." "$C_RESET"
dim "Прод-запуск: npm start (из корня проекта, каталог data/ должен быть writable)."
