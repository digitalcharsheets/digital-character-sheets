#!/usr/bin/env bash
# Оркестратор Windows-smoke трея через win11-stand (харнесс в
# DigitalCharsheets-workspace/tools/win11-stand/). Запускает:
#   1) win11-smoke.ps1 — CLI/запуск/второй экземпляр/stop/restart/exit/
#      --background/--shutdown/старый консольный процесс/отсутствие node.exe;
#   2) win11-firstrun.ps1 — первый вход (авто-диалог в --background, копирование
#      пароля, чекбокс автозапуска/Startup-ярлык, open, setFirstRunSeen, меню,
#      --shutdown --report-running → 4);
#   3) win11-settings.ps1 — параметры/порт (фиксированный/занятый), автозапуск,
#      backup, restore, moveData/cleanupPending/recovery;
#   4) win11-language.ps1 — выбор языка трея: auto/en/ru, немедленное
#      применение setLanguage, persist после рестарта, откат при ошибке,
#      CLI --lang/desktop.json;
#   5) LAN-фазы (UAC отмена → 2; allow → 0 и правило есть; remove → 0 и правила
#      нет): UAC кликается с хоста по координатам харнесса.
#
# Требует поднятую RDP-сессию (win11-stand.sh up) либо --with-session.
# Сам RDP не поднимает, если сессия уже есть. Скриншоты UAC и лог — в
# scripts/wintray/build/win11-smoke/evidence/ (gitignored).
#
#   bash scripts/wintray/tests/windows/run-win11-smoke.sh [--with-session]
#       [--skip-firstrun] [--skip-settings] [--skip-language] [--skip-lan]
#       [--skip-smoke] [--skip-prepare] [--rebuild] [--no-cleanup]
#       [--uac-delay SEC]
set -u

HERE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
REPO_ROOT=$(cd -- "$HERE/../../../.." && pwd)
WORKSPACE_ROOT=$(cd -- "$REPO_ROOT/../DigitalCharsheets-workspace" && pwd)
HARNESS=${WIN11_STAND:-"$WORKSPACE_ROOT/tools/win11-stand/win11-stand.sh"}
OUT_DIR="$REPO_ROOT/scripts/wintray/build/win11-smoke"
ZIP="$OUT_DIR/fake-kit.zip"
EVIDENCE="$OUT_DIR/evidence"
WIN_ZIP='%TEMP%\dcs-win11-stand\fake-kit.zip'

WITH_SESSION=0
SKIP_LAN=0
SKIP_SMOKE=0
SKIP_FIRSTRUN=0
SKIP_SETTINGS=0
SKIP_LANGUAGE=0
SKIP_PREPARE=0
REBUILD=0
NO_CLEANUP=0
UAC_DELAY=${WIN11_UAC_DELAY:-4}

while [ $# -gt 0 ]; do
    case "$1" in
        --with-session) WITH_SESSION=1; shift ;;
        --skip-lan) SKIP_LAN=1; shift ;;
        --skip-smoke) SKIP_SMOKE=1; shift ;;
        --skip-firstrun) SKIP_FIRSTRUN=1; shift ;;
        --skip-settings) SKIP_SETTINGS=1; shift ;;
        --skip-language) SKIP_LANGUAGE=1; shift ;;
        --skip-prepare) SKIP_PREPARE=1; shift ;;
        --rebuild) REBUILD=1; shift ;;
        --no-cleanup) NO_CLEANUP=1; shift ;;
        --uac-delay) UAC_DELAY=${2:-4}; shift 2 ;;
        -h|--help)
            sed -n '2,22p' "$0"
            exit 0
            ;;
        *) echo "ERROR: неизвестный аргумент: $1" >&2; exit 64 ;;
    esac
done

if [ ! -f "$HARNESS" ]; then
    echo "ERROR: не найден win11-stand: $HARNESS (задайте WIN11_STAND)" >&2
    exit 1
fi
HARNESS_CMD=(bash "$HARNESS")

mkdir -p "$EVIDENCE"
STAMP=$(date +%Y%m%d-%H%M%S)
LOG="$EVIDENCE/run-$STAMP.log"
exec > >(tee "$LOG") 2>&1
echo "== WINTRAY Win11 smoke: $STAMP =="
echo "harness: $HARNESS"
echo "log: $LOG"

SESSION_STARTED=0
if "${HARNESS_CMD[@]}" status >/dev/null 2>&1; then
    echo "RDP-сессия уже поднята."
else
    if [ "$WITH_SESSION" = 1 ]; then
        echo "Поднимаю RDP-сессию (--with-session)..."
        if ! "${HARNESS_CMD[@]}" up; then
            echo "RESULT: FAILED (не удалось поднять RDP-сессию)" >&2
            exit 1
        fi
        SESSION_STARTED=1
    else
        echo "ERROR: RDP-сессия не поднята. Запустите '$HARNESS up' или добавьте --with-session." >&2
        exit 1
    fi
fi

cleanup_session() {
    if [ "$NO_CLEANUP" = 0 ]; then
        "${HARNESS_CMD[@]}" exec -t 60 --file "$HERE/win11-lan.ps1" -Phase cleanup >/dev/null 2>&1 || true
        "${HARNESS_CMD[@]}" cleanup >/dev/null 2>&1 || true
    fi
    if [ "$SESSION_STARTED" = 1 ]; then
        "${HARNESS_CMD[@]}" down >/dev/null 2>&1 || true
    fi
}
trap cleanup_session EXIT

# --- подготовка фейкового kit ------------------------------------------------
if [ "$REBUILD" = 1 ] || { [ "$SKIP_PREPARE" = 0 ] && [ ! -f "$ZIP" ]; }; then
    echo "== Сборка фейкового kit =="
    if ! node "$HERE/prepare-fake-kit.mjs"; then
        echo "RESULT: FAILED (не удалось собрать фейковый kit)" >&2
        exit 1
    fi
elif [ ! -f "$ZIP" ]; then
    echo "ERROR: нет $ZIP (уберите --skip-prepare или добавьте --rebuild)" >&2
    exit 1
fi

echo "== Push fake-kit.zip на Windows ($(stat -c '%s' "$ZIP") Б) =="
if ! "${HARNESS_CMD[@]}" push "$ZIP" "$WIN_ZIP"; then
    echo "RESULT: FAILED (push fake-kit.zip)" >&2
    exit 1
fi

FAILURES=0

# Общие функции сценариев (Pass/Check/Wait-Until/.../P-вызовы) — на Windows
# сценарии запускаются одним payload.ps1, поэтому win11-common.ps1 кладём в
# %TEMP%\dcs-win11-stand отдельно.
echo "== Push win11-common.ps1 на Windows =="
if "${HARNESS_CMD[@]}" push "$HERE/win11-common.ps1" '%TEMP%\dcs-win11-stand\win11-common.ps1'; then
    echo "COMMON: pushed"
else
    echo "COMMON: FAILED"
    FAILURES=$((FAILURES + 1))
fi

# --- основной сценарий -------------------------------------------------------
if [ "$SKIP_SMOKE" = 0 ]; then
    echo ""
    echo "== win11-smoke.ps1 =="
    SMOKE_OUT=$("${HARNESS_CMD[@]}" exec -t 240 --file "$HERE/win11-smoke.ps1" -KitZip "$WIN_ZIP" 2>&1)
    RC=$?
    printf '%s\n' "$SMOKE_OUT"
    if [ "$RC" -eq 0 ] && printf '%s' "$SMOKE_OUT" | grep -q 'SMOKE RESULT: PASSED'; then
        echo "SMOKE: PASSED"
    else
        echo "SMOKE: FAILED (exit $RC)"
        FAILURES=$((FAILURES + 1))
    fi
fi

# --- первый вход и автозапуск ------------------------------------------------
if [ "$SKIP_FIRSTRUN" = 0 ]; then
    echo ""
    echo "== win11-firstrun.ps1 =="
    FIRST_OUT=$("${HARNESS_CMD[@]}" exec -t 240 --file "$HERE/win11-firstrun.ps1" -KitZip "$WIN_ZIP" 2>&1)
    RC=$?
    printf '%s\n' "$FIRST_OUT"
    if [ "$RC" -eq 0 ] && printf '%s' "$FIRST_OUT" | grep -q 'FIRST-RUN RESULT: PASSED'; then
        echo "FIRSTRUN: PASSED"
    else
        echo "FIRSTRUN: FAILED (exit $RC)"
        FAILURES=$((FAILURES + 1))
    fi
fi

# --- параметры/порт/backup/restore/moveData (этапы 7–9) ----------------------
if [ "$SKIP_SETTINGS" = 0 ]; then
    echo ""
    echo "== win11-settings.ps1 =="
    SETTINGS_OUT=$("${HARNESS_CMD[@]}" exec -t 300 --file "$HERE/win11-settings.ps1" -KitZip "$WIN_ZIP" 2>&1)
    RC=$?
    printf '%s\n' "$SETTINGS_OUT"
    if [ "$RC" -eq 0 ] && printf '%s' "$SETTINGS_OUT" | grep -q 'SETTINGS RESULT: PASSED'; then
        echo "SETTINGS: PASSED"
    else
        echo "SETTINGS: FAILED (exit $RC)"
        FAILURES=$((FAILURES + 1))
    fi
fi

# --- язык трея/CLI (rc.2) ----------------------------------------------------
if [ "$SKIP_LANGUAGE" = 0 ]; then
    echo ""
    echo "== win11-language.ps1 =="
    LANGUAGE_OUT=$("${HARNESS_CMD[@]}" exec -t 300 --file "$HERE/win11-language.ps1" -KitZip "$WIN_ZIP" 2>&1)
    RC=$?
    printf '%s\n' "$LANGUAGE_OUT"
    if [ "$RC" -eq 0 ] && printf '%s' "$LANGUAGE_OUT" | grep -q 'LANGUAGE RESULT: PASSED'; then
        echo "LANGUAGE: PASSED"
    else
        echo "LANGUAGE: FAILED (exit $RC)"
        FAILURES=$((FAILURES + 1))
    fi
fi

# --- LAN/UAC -----------------------------------------------------------------
if [ "$SKIP_LAN" = 0 ]; then
    SIZE=${WIN11_SIZE:-1440x900}
    W=${SIZE%x*}
    H=${SIZE#*x}
    YES_X=${WIN11_UAC_YES_X:-$((W / 2 - 91))}
    NO_X=${WIN11_UAC_NO_X:-$((W / 2 + 104))}
    UAC_Y=${WIN11_UAC_Y:-$((H / 2 + 146))}
    echo ""
    echo "LAN/UAC: координаты для ${SIZE}: Да=(${YES_X},${UAC_Y}), Нет=(${NO_X},${UAC_Y}), задержка ${UAC_DELAY}s"

    run_lan_case() {
        local action=$1 expected=$2 click=$3 label=$4
        echo ""
        echo "== LAN $label: --${action}-lan, ожидаемый код $expected =="
        local prep_out prep_rc
        prep_out=$("${HARNESS_CMD[@]}" exec -t 90 --file "$HERE/win11-lan.ps1" -Action "$action" -Phase prepare -ExpectedExit "$expected" -KitZip "$WIN_ZIP" 2>&1)
        prep_rc=$?
        printf '%s\n' "$prep_out"
        if [ "$prep_rc" -ne 0 ] || ! printf '%s' "$prep_out" | grep -q 'PREPARE_OK'; then
            echo "LAN $label: FAILED (prepare exit $prep_rc; маркер PREPARE_OK не найден)"
            return 1
        fi
        sleep "$UAC_DELAY"
        "${HARNESS_CMD[@]}" shot "$EVIDENCE/lan-${label}-uac.png" >/dev/null 2>&1 || true
        local x=$YES_X
        if [ "$click" = "no" ]; then x=$NO_X; fi
        "${HARNESS_CMD[@]}" click "$x" "$UAC_Y"
        sleep 1.2
        local fin_out fin_rc
        fin_out=$("${HARNESS_CMD[@]}" exec -t 120 --file "$HERE/win11-lan.ps1" -Action "$action" -Phase finish -ExpectedExit "$expected" 2>&1)
        fin_rc=$?
        printf '%s\n' "$fin_out"
        if [ "$fin_rc" -eq 0 ] && printf '%s' "$fin_out" | grep -q 'LAN RESULT: PASSED'; then
            echo "LAN $label: PASSED"
            return 0
        fi
        echo "LAN $label: FAILED (finish exit $fin_rc)"
        return 1
    }

    if run_lan_case allow 2 no cancel; then :; else FAILURES=$((FAILURES + 1)); fi
    if run_lan_case allow 0 yes allow; then :; else FAILURES=$((FAILURES + 1)); fi
    if run_lan_case remove 0 yes remove; then :; else FAILURES=$((FAILURES + 1)); fi
fi

echo ""
if [ "$FAILURES" -eq 0 ]; then
    echo "RESULT: PASSED"
    echo "Log: $LOG"
    echo "Evidence: $EVIDENCE"
    exit 0
fi
echo "RESULT: FAILED ($FAILURES failed block(s))" >&2
echo "Log: $LOG"
echo "Evidence: $EVIDENCE"
exit 1
