# shellcheck shell=bash
# shellcheck disable=SC2034 # C_* читают скрипты, которые подключают этот файл
# Общий вывод и проверка команд для scripts/*.sh.
# Подключать после `set -Eeuo pipefail` и до первого использования step/ok/die.

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  C_RESET=$'\033[0m'
  C_DIM=$'\033[2m'
  C_RED=$'\033[31m'
  C_GREEN=$'\033[32m'
  C_YELLOW=$'\033[33m'
  C_BLUE=$'\033[36m'
  C_BOLD=$'\033[1m'
else
  C_RESET=""
  C_DIM=""
  C_RED=""
  C_GREEN=""
  C_YELLOW=""
  C_BLUE=""
  C_BOLD=""
fi

step() { printf '\n%s▶%s %s\n' "$C_BLUE" "$C_RESET" "$*"; }
ok() { printf '%s✓%s %s\n' "$C_GREEN" "$C_RESET" "$*"; }
warn() { printf '%s!%s %s\n' "$C_YELLOW" "$C_RESET" "$*" >&2; }
die() {
  printf '%s✗%s %s\n' "$C_RED" "$C_RESET" "$*" >&2
  exit 1
}
dim() { printf '%s%s%s\n' "$C_DIM" "$*" "$C_RESET"; }

need() { command -v "$1" > /dev/null 2>&1 || die "Не найдено: $1. ${2:-}"; }
have() { command -v "$1" > /dev/null 2>&1; }
