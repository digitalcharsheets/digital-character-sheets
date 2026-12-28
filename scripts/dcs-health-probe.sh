#!/usr/bin/env bash
# ============================================================================
#  scripts/dcs-health-probe.sh — внешний пробник /api/health
#
#  Проверяет, что приложение живо и готово принимать записи:
#    1) GET <URL> отвечает ровно HTTP 200 в пределах таймаута;
#    2) JSON-тело содержит status="ok" и checks.dataDir="ok".
#  Счётчик подряд идущих неудач хранится в файле состояния: на пороге
#  (по умолчанию 3) скрипт выходит с кодом 1 и, если задан DCS_ALERT_WEBHOOK,
#  отправляет туда JSON. Пока неудач меньше порога, код выхода 0: одиночный
#  сбой ещё не алерт. После успеха счётчик сбрасывается.
#
#  Запуск: bash scripts/dcs-health-probe.sh [URL]
#  Для systemd: scripts/deploy/dcs-health-probe.service + .timer (раз в минуту).
#  Зависимости: curl и node (jq не нужен); JSON разбирает node.
#
#  Окружение:
#    DCS_HEALTH_URL                URL проверки (по умолчанию
#                                  http://127.0.0.1:3000/api/health)
#    DCS_HEALTH_TIMEOUT            таймаут curl, секунды (по умолчанию 5)
#    DCS_HEALTH_FAILURE_THRESHOLD  сколько неудач подряд до алерта (3)
#    DCS_PROBE_STATE_FILE          файл счётчика (по умолчанию
#                                  ${XDG_STATE_HOME:-$HOME/.local/state}/
#                                  dcs-health-probe/consecutive-failures)
#    DCS_ALERT_WEBHOOK             необязательный URL вебхука: POST JSON
#                                  (значение и его query никогда не логируются)
#
#  Коды выхода: 0 — ok или неудач меньше порога; 1 — порог достигнут (алерт);
#               2 — ошибка конфигурации/окружения (проба не выполнена).
#  Проверка: tests/unit/health-probe.test.ts. Документация:
#            docs/deployment.md → "Monitoring and alerts".
# ============================================================================

set -Eeuo pipefail

DEFAULT_URL="http://127.0.0.1:3000/api/health"
URL="${DCS_HEALTH_URL:-$DEFAULT_URL}"
TIMEOUT="${DCS_HEALTH_TIMEOUT:-5}"
THRESHOLD="${DCS_HEALTH_FAILURE_THRESHOLD:-3}"
STATE_FILE="${DCS_PROBE_STATE_FILE:-}"
ALERT_WEBHOOK="${DCS_ALERT_WEBHOOK:-}"

usage() {
  cat << 'EOF'
dcs-health-probe.sh — внешний пробник /api/health (curl + node, без jq)

Использование:
  bash scripts/dcs-health-probe.sh [URL]
  bash scripts/dcs-health-probe.sh --url URL

URL важнее DCS_HEALTH_URL; по умолчанию http://127.0.0.1:3000/api/health.
Успех: HTTP 200, status="ok" и checks.dataDir="ok". Три неудачи подряд
(порог DCS_HEALTH_FAILURE_THRESHOLD) — алерт и exit 1; ниже порога — exit 0.
Если задан DCS_ALERT_WEBHOOK, на пороге и далее каждые N неудач туда уходит
POST JSON; URL вебхука в лог не попадает.

Окружение:
  DCS_HEALTH_URL                URL проверки (по умолчанию http://127.0.0.1:3000/api/health)
  DCS_HEALTH_TIMEOUT            таймаут запроса в секундах (5)
  DCS_HEALTH_FAILURE_THRESHOLD  неудач подряд до алерта (3)
  DCS_PROBE_STATE_FILE          файл счётчика неудач
  DCS_ALERT_WEBHOOK             необязательный вебхук для POST JSON

Коды выхода: 0 — ok или неудач меньше порога; 1 — порог достигнут;
             2 — ошибка конфигурации/окружения.
EOF
}

log() {
  printf '%s dcs-health-probe: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

err() {
  printf '%s dcs-health-probe: ERROR: %s\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
}

fail_config() {
  err "$*"
  exit 2
}

# Адрес для лога и алерта: без query/fragment и userinfo — в них может быть
# токен, а вебхук/журнал не место для секретов.
sanitize_url() {
  local value="$1"
  value="${value%%\?*}"
  value="${value%%#*}"
  printf '%s' "$value" | sed -E 's#^([A-Za-z][A-Za-z0-9+.-]*://)[^/@]*@#\1#'
}

need() {
  command -v "$1" > /dev/null 2>&1 || fail_config "не найдено: $1${2:+ ($2)}"
}

# ── аргументы ───────────────────────────────────────────────────────────────
POSITIONAL=0
while [ $# -gt 0 ]; do
  case "$1" in
    -h | --help)
      usage
      exit 0
      ;;
    --url)
      shift
      [ $# -gt 0 ] && [ -n "$1" ] || fail_config "--url требует URL"
      URL="$1"
      ;;
    --url=*)
      URL="${1#--url=}"
      [ -n "$URL" ] || fail_config "--url= требует URL"
      ;;
    -*)
      err "неизвестный флаг: $1 (см. --help)"
      exit 2
      ;;
    *)
      [ "$POSITIONAL" -eq 0 ] || fail_config "лишний аргумент: $1"
      URL="$1"
      POSITIONAL=1
      ;;
  esac
  shift
done

case "$URL" in
  http://* | https://*) ;;
  *) fail_config "URL должен начинаться с http:// или https://" ;;
esac

case "$TIMEOUT" in
  '' | *[!0-9]*) fail_config "DCS_HEALTH_TIMEOUT: ожидается целое число секунд" ;;
esac
[ "$TIMEOUT" -ge 1 ] && [ "$TIMEOUT" -le 300 ] \
  || fail_config "DCS_HEALTH_TIMEOUT: допустимо 1..300 секунд"

case "$THRESHOLD" in
  '' | *[!0-9]*) fail_config "DCS_HEALTH_FAILURE_THRESHOLD: ожидается целое число" ;;
esac
[ "$THRESHOLD" -ge 1 ] && [ "$THRESHOLD" -le 10000 ] \
  || fail_config "DCS_HEALTH_FAILURE_THRESHOLD: допустимо 1..10000"

if [ -z "$STATE_FILE" ]; then
  STATE_DIR="${XDG_STATE_HOME:-${HOME:-/tmp}/.local/state}/dcs-health-probe"
  STATE_FILE="${STATE_DIR%/}/consecutive-failures"
fi
STATE_FILE="${STATE_FILE%/}"

need curl
need node

SAFE_URL="$(sanitize_url "$URL")"

# ── состояние ───────────────────────────────────────────────────────────────
# Счётчик переживает запуски таймера (каждый тик — новый процесс). Битая или
# отсутствующая запись означает «неудач не было», а не падение пробы.
read_failures() {
  local value=""
  if [ -r "$STATE_FILE" ]; then
    IFS= read -r value < "$STATE_FILE" || true
  fi
  # Только короткое десятичное число: мусор, ведущие нули (bash принял бы их
  # за восьмеричную запись) и переполнение считаем «неудач не было».
  case "$value" in
    '' | *[!0-9]* | ??????????*) value=0 ;;
    *) value=$((10#$value)) ;;
  esac
  printf '%s' "$value"
}

write_state() {
  local value="$1" dir tmp
  dir="$(dirname "$STATE_FILE")"
  if ! mkdir -p "$dir" 2> /dev/null; then
    err "не удалось создать каталог состояния: $dir"
    return 1
  fi
  tmp="${STATE_FILE}.tmp.$$"
  if ! printf '%s\n' "$value" > "$tmp" 2> /dev/null; then
    rm -f "$tmp" 2> /dev/null || true
    err "не удалось записать состояние: $STATE_FILE"
    return 1
  fi
  if ! mv -f "$tmp" "$STATE_FILE" 2> /dev/null; then
    rm -f "$tmp" 2> /dev/null || true
    err "не удалось обновить состояние: $STATE_FILE"
    return 1
  fi
}

# ── запрос и разбор ответа ──────────────────────────────────────────────────
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/dcs-health-probe.XXXXXX")" \
  || fail_config "не удалось создать временный каталог"
BODY_FILE="$TMP_DIR/body.json"
cleanup() {
  rm -rf "$TMP_DIR" 2> /dev/null || true
}
trap cleanup EXIT

http_code="000"
curl_rc=0
http_code="$(curl -sS --max-time "$TIMEOUT" --max-filesize 262144 \
  -H 'Accept: application/json' -o "$BODY_FILE" -w '%{http_code}' \
  "$URL" 2> /dev/null)" || curl_rc=$?
case "$http_code" in
  [0-9][0-9][0-9]) ;;
  *) http_code="000" ;;
esac

# Поля ответа — только белый список: status, checks.dataDir, checks.disk,
# freeBytes, totalBytes, uptime. Тело и пути в лог не попадают, поэтому
# посторонний сервер на этом URL не сможет засорить журнал.
default_detail="status=- dataDir=- disk=- freeBytes=- totalBytes=- uptime=-"
detail="$default_detail"
parse_rc=2
if [ "$curl_rc" -eq 0 ] && [ -s "$BODY_FILE" ]; then
  parse_rc=0
  detail="$(
    node - "$BODY_FILE" << 'NODE'
const fs = require('node:fs');
const file = process.argv[2];
const text = (value) =>
  typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,40}$/.test(value)
    ? value
    : '-';
const number = (value) =>
  typeof value === 'number' && Number.isFinite(value)
    ? String(Math.trunc(value))
    : '-';
let data;
try {
  data = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch {
  data = null;
}
if (!data || typeof data !== 'object' || Array.isArray(data)) {
  process.stdout.write(
    'status=invalid-json dataDir=- disk=- freeBytes=- totalBytes=- uptime=-\n',
  );
  process.exit(2);
}
const checks =
  data.checks && typeof data.checks === 'object' && !Array.isArray(data.checks)
    ? data.checks
    : {};
const disk =
  data.disk && typeof data.disk === 'object' && !Array.isArray(data.disk)
    ? data.disk
    : {};
const fields = [
  `status=${text(data.status)}`,
  `dataDir=${text(checks.dataDir)}`,
  `disk=${text(checks.disk)}`,
  `freeBytes=${number(disk.freeBytes)}`,
  `totalBytes=${number(disk.totalBytes)}`,
  `uptime=${number(data.uptime)}`,
];
process.stdout.write(`${fields.join(' ')}\n`);
if (data.status === 'ok' && checks.dataDir === 'ok' && checks.disk !== 'low')
  process.exit(0);
process.exit(1);
NODE
  )" || parse_rc=$?
fi

# Успех — только HTTP 200 + status="ok" + checks.dataDir="ok". Низкое место
# health отдаёт как 503/degraded; проверка disk != "low" — страховка от
# несогласованного ответа (200/ok при low), отдельный запрос не нужен.
healthy=0
if [ "$curl_rc" -eq 0 ] && [ "$http_code" = "200" ] && [ "$parse_rc" -eq 0 ]; then
  healthy=1
fi

# ── алерт в вебхук ──────────────────────────────────────────────────────────
# JSON собирает node: URL/поля не подставляются в шаблон строки, а URL вебхука
# вообще не попадает в payload и в лог. Ошибка доставки не отменяет exit 1:
# следующий порог повторит попытку.
send_alert() {
  local failures="$1" payload rc=0
  payload="$(node -e '
const [url, http, detail, failures, threshold] = process.argv.slice(1);
const field = (name) => {
  const match = new RegExp(`(?:^| )${name}=([^ ]*)`).exec(detail);
  return match ? match[1] : "-";
};
const intOrNull = (name) =>
  /^\d+$/.test(field(name)) ? Number(field(name)) : null;
process.stdout.write(
  JSON.stringify({
    source: "dcs-health-probe",
    event: "health_alert",
    service: "Digital Character Sheets",
    url,
    httpStatus: /^\d{3}$/.test(http) ? Number(http) : 0,
    health: {
      status: field("status"),
      dataDir: field("dataDir"),
      disk: field("disk"),
      freeBytes: intOrNull("freeBytes"),
      totalBytes: intOrNull("totalBytes"),
      uptime: intOrNull("uptime"),
    },
    consecutiveFailures: Number(failures),
    threshold: Number(threshold),
    checkedAt: new Date().toISOString(),
  }),
);
' "$SAFE_URL" "$http_code" "$detail" "$failures" "$THRESHOLD")" || return 1
  curl -fsS --max-time "$TIMEOUT" -X POST \
    -H 'Content-Type: application/json' --data "$payload" \
    -o /dev/null "$ALERT_WEBHOOK" 2> /dev/null || rc=$?
  [ "$rc" -eq 0 ]
}

# ── решение ─────────────────────────────────────────────────────────────────
prev="$(read_failures)"

if [ "$healthy" -eq 1 ]; then
  write_state 0 || exit 2
  if [ "$prev" -gt 0 ]; then
    log "OK ${detail} url=${SAFE_URL} recoveredAfter=${prev}"
  else
    log "OK ${detail} url=${SAFE_URL}"
  fi
  case " ${detail} " in
    *" disk=error "*)
      log "WARN url=${SAFE_URL} checks.disk=error: свободное место не проверено (statfs недоступен); следите за диском отдельно (df)"
      ;;
  esac
  exit 0
fi

failures=$((prev + 1))
write_state "$failures" || exit 2
log "FAIL ${detail} url=${SAFE_URL} http=${http_code} curlExit=${curl_rc} consecutive=${failures}/${THRESHOLD}"

if [ "$failures" -lt "$THRESHOLD" ]; then
  exit 0
fi

# Алерт на пороге и далее каждые THRESHOLD неудач (3, 6, 9, ...): потерянную
# доставку повторит следующий порог, но журнал не заливается каждую минуту.
if [ $((failures % THRESHOLD)) -eq 0 ]; then
  if [ -n "$ALERT_WEBHOOK" ]; then
    if send_alert "$failures"; then
      log "ALERT consecutive=${failures}/${THRESHOLD} webhook=delivered"
    else
      log "ALERT consecutive=${failures}/${THRESHOLD} webhook=failed"
    fi
  else
    log "ALERT consecutive=${failures}/${THRESHOLD} webhook=not-configured"
  fi
fi

exit 1
