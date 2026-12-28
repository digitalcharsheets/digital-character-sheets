# shellcheck shell=bash
# Переключатель удалённого прогона для predeploy.sh и visual.sh.
# Подключать после `set -Eeuo pipefail` и до первого использования.
#
# Приложение не знает, куда уходит работа: оно лишь получает команду-адаптер.
# Источников два, в порядке приоритета:
#   1) переменная окружения DCS_REMOTE_CMD — разовый прогон или CI;
#   2) файл `.dcs-remote` в корне рабочей копии (в git не входит) — чтобы
#      новые сессии и люди не набирали export руками.
# Пустой файл, только комментарии или отсутствие обоих — локальный прогон.

# Печатает команду-адаптер и возвращает 0, если прогон нужно делегировать.
dcs_remote_cmd() {
  local app_dir="$1" file line
  if [ -n "${DCS_REMOTE_CMD:-}" ]; then
    printf '%s\n' "$DCS_REMOTE_CMD"
    return 0
  fi
  file="$app_dir/.dcs-remote"
  [ -s "$file" ] || return 1
  line="$(grep -m1 -v -E '^[[:space:]]*(#|$)' "$file" 2> /dev/null || true)"
  [ -n "$line" ] || return 1
  printf '%s\n' "$line" | sed -e 's/[[:space:]]*$//'
}
