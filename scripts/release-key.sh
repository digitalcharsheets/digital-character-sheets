#!/usr/bin/env bash
# ============================================================================
#  release-key.sh — однократная генерация ключа подписи релизов
#
#  Создаёт отдельный SSH Ed25519-ключ с паролем вне git-репозитория и
#  публикует только публичную часть:
#    ../.secrets/dcs-release-signing      приватный, 0600, не коммитится
#    keys/release-signing.pub             публичный
#    keys/allowed_signers                 для ssh-keygen -Y verify
#
#  Запуск: bash scripts/release-key.sh
#  Пароль задаёт ssh-keygen интерактивно; скрипт его не читает и не хранит.
# ============================================================================

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd -P)"
SECRETS="${DCS_SECRETS_DIR:-$(cd "$ROOT/.." && pwd -P)/.secrets}"
KEY="${DCS_RELEASE_SIGNING_KEY:-$SECRETS/dcs-release-signing}"
PUB="$ROOT/keys/release-signing.pub"
ALLOWED="$ROOT/keys/allowed_signers"
IDENTITY="${DCS_RELEASE_SIGNER:-release@digitalcharsheets}"

die() {
  printf 'release-key: %s\n' "$*" >&2
  exit 1
}

command -v ssh-keygen > /dev/null 2>&1 || die "нет ssh-keygen (OpenSSH)"
[ ! -e "$KEY" ] || die "ключ уже существует: $KEY (ротацию делайте вручную)"
mkdir -p "$SECRETS" "$ROOT/keys"
chmod 700 "$SECRETS"

umask 077
printf 'release-key: создаю %s; ssh-keygen спросит пароль\n' "$KEY"
ssh-keygen -t ed25519 -C "$IDENTITY" -f "$KEY"
chmod 600 "$KEY"
cp "$KEY.pub" "$PUB"
printf '%s %s\n' "$IDENTITY" "$(cat "$PUB")" > "$ALLOWED"

printf '\nrelease-key: готово\n'
printf '  fingerprint: %s\n' "$(ssh-keygen -lf "$PUB" | awk '{print $2}')"
printf '  public:      %s\n' "$PUB"
printf '  allowed:     %s\n' "$ALLOWED"
printf '\nДальше:\n'
printf '  1. git add keys/release-signing.pub keys/allowed_signers\n'
printf '  2. добавьте публичный ключ в GitHub как Signing Key\n'
printf '  3. подписывайте релиз: DCS_RELEASE_SIGNING_KEY=%s npm run release\n' "$KEY"
