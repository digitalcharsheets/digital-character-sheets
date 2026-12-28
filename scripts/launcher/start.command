#!/bin/bash
# Запуск Л1-комплекта на macOS: runtime/node, если он есть, иначе системный node.
# Вся логика — в launcher.mjs; обёртка только выбирает Node и передаёт аргументы.
set -eu
cd "$(dirname "$0")"
LAUNCHER=launcher.mjs
if [ ! -f "$LAUNCHER" ] && [ -f ../launcher.mjs ]; then
  LAUNCHER=../launcher.mjs
fi
if [ -f runtime/node ]; then
  if [ ! -x runtime/node ]; then
    chmod +x runtime/node 2> /dev/null || true
  fi
  if [ ! -x runtime/node ]; then
    echo "runtime/node не исполняемый: выполните chmod +x runtime/node или перераспакуйте архив." >&2
    exit 1
  fi
  exec ./runtime/node "$LAUNCHER" "$@"
fi
if ! command -v node > /dev/null 2>&1; then
  echo "Node.js не найден. Установите Node.js 22.12+ (LTS 24) или используйте L1-комплект с runtime/." >&2
  exit 1
fi
exec node "$LAUNCHER" "$@"
