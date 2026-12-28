#!/usr/bin/env bash
# ============================================================================
#  scripts/perf/stand-nightly.sh — ночной test:load на перф-стенде
#
#  Запускается cron/systemd на стенде из каталога приложения. Делает свежую
#  сборку (отключается DCS_PERF_NIGHTLY_BUILD=0), один прогон всех сценариев
#  на малом листе, три прогона share-page на большом листе (--big-share,
#  медиана по D6) и три прогона игрового профиля party-idle/party-active
#  (100 столов, 20 с на сценарий, --assert, медиана по D6), складывает
#  артефакты и summary.md (с Δ к baseline ~/dcs-perf/artifacts/baseline-0.56.1,
#  если он есть) в ~/dcs-perf/artifacts/nightly/<stamp>/, пишет лог в
#  ~/dcs-perf/logs/. Хранит ночные артефакты 30 дней; ручной архив —
#  ~/dcs-perf/artifacts/archive/ (ротация его не трогает).
#
#  Секреты не нужны: privacy-off конфиг для сидинга создаёт scripts/load.mjs →
#  scripts/lib/perf-http.mjs сам; продуктовый конфиг и data/ не затрагиваются.
# ============================================================================
set -uo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$APP_DIR"
STAMP="$(date -Is | tr ':' '-')"
LOG_DIR="${DCS_PERF_LOG_DIR:-$HOME/dcs-perf/logs}"
NIGHTLY_ROOT="${DCS_PERF_NIGHTLY_DIR:-$HOME/dcs-perf/artifacts/nightly}"
RUN_DIR="$NIGHTLY_ROOT/$STAMP"
LOG="$LOG_DIR/nightly-load-$STAMP.log"
mkdir -p "$LOG_DIR" "$RUN_DIR"
exec > >(tee -a "$LOG") 2>&1

echo "== ночной test:load $STAMP =="
echo "приложение: $APP_DIR"
echo "коммит: $(git rev-parse HEAD 2> /dev/null || echo нет)"
echo "версия: $(node -p "require('./package.json').version" 2> /dev/null || echo '?')"

BUILD="${DCS_PERF_NIGHTLY_BUILD:-1}"
if [ "$BUILD" != "0" ]; then
  echo "== сборка перед ночным прогоном =="
  if ! npm run build; then
    echo "ночной прогон: сборка не удалась" >&2
    exit 1
  fi
fi

SMALL_DIR="$RUN_DIR/small"
BIG_DIR="$RUN_DIR/big"
PARTY_DIR="$RUN_DIR/party"
BASELINE_DIR="${DCS_PERF_BASELINE_DIR:-$HOME/dcs-perf/artifacts/baseline-0.56.1}"
COMPARE_ARGS=()
if [ -f "$BASELINE_DIR/load.json" ]; then
  COMPARE_ARGS=(--compare "$BASELINE_DIR")
  echo "baseline для Δ: $BASELINE_DIR"
else
  echo "baseline для Δ не найден ($BASELINE_DIR): summary без Δ"
fi
set +e
echo "== малый прогон (все сценарии) =="
node scripts/perf/run.mjs load --app-dir "$APP_DIR" --out-dir "$SMALL_DIR" --warmup 3 "${COMPARE_ARGS[@]}"
SMALL_EXIT=$?
echo "== большой лист: share-page × 3 (медиана) =="
node scripts/perf/run.mjs load --app-dir "$APP_DIR" --out-dir "$BIG_DIR" --runs 3 --scenarios share-page --big-share --warmup 3 "${COMPARE_ARGS[@]}"
BIG_EXIT=$?
echo "== игровой профиль: party-idle/party-active × 3 (20 с, медиана, --assert) =="
node scripts/perf/run.mjs load --app-dir "$APP_DIR" --out-dir "$PARTY_DIR" --runs 3 --assert --scenarios party-idle,party-active --duration 20 --warmup 3 "${COMPARE_ARGS[@]}"
PARTY_EXIT=$?
set -e

{
  echo "# Ночной test:load $STAMP"
  echo
  echo "- Приложение: \`$APP_DIR\`; коммит \`$(git rev-parse HEAD 2> /dev/null || echo нет)\`; BUILD_ID \`$(cat .next/BUILD_ID 2> /dev/null || echo нет)\`"
  echo "- Хост: \`$(hostname)\`; Node $(node -v)"
  echo "- Малый прогон (все сценарии, 1 прогон): exit $SMALL_EXIT"
  echo "- Большой лист (share-page, 3 прогона, медиана): exit $BIG_EXIT"
  echo "- Игровой профиль (party-idle/party-active, 3 прогона, медиана, --assert): exit $PARTY_EXIT"
  echo
  echo "## Малый прогон (все сценарии)"
  echo
  cat "$SMALL_DIR/summary.md" 2> /dev/null || echo "summary.md не создан"
  echo
  echo "## Большой лист (share-page, 3 прогона, медиана)"
  echo
  cat "$BIG_DIR/summary.md" 2> /dev/null || echo "summary.md не создан"
  echo
  echo "## Игровой профиль (party-idle/party-active, 3 прогона, медиана)"
  echo
  cat "$PARTY_DIR/summary.md" 2> /dev/null || echo "summary.md не создан"
} > "$RUN_DIR/summary.md"

# Retention: ночные артефакты храним 30 дней; ручной архив не трогаем.
find "$NIGHTLY_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime +30 \
  ! -path "$RUN_DIR" -exec rm -rf {} + 2> /dev/null || true

echo "== итог =="
echo "малый: exit $SMALL_EXIT; большой лист: exit $BIG_EXIT; игровой профиль: exit $PARTY_EXIT"
echo "артефакты: $RUN_DIR"
echo "сводка: $RUN_DIR/summary.md"
echo "лог: $LOG"
if [ "$SMALL_EXIT" -ne 0 ] || [ "$BIG_EXIT" -ne 0 ] || [ "$PARTY_EXIT" -ne 0 ]; then
  exit 1
fi
