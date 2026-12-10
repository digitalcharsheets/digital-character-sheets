import { PARTY_LIMITS } from './limits';

/**
 * Общие проверки полей приглашения. Их читают и общий код в `party.json`, и
 * именные приглашения в `invites.json`: одинаковые правила не должны
 * расходиться между двумя файлами.
 */

const INVITE_HASH_RE = /^[0-9a-f]{64}$/;

export function isInviteHash(value: unknown): value is string {
  return typeof value === 'string' && INVITE_HASH_RE.test(value);
}

export function isValidIsoDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    Number.isFinite(Date.parse(value))
  );
}

/** Счётчик использований: целое >= 0. */
export function isInviteUses(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Лимит использований: целое 1..inviteMaxUses. */
export function isInviteMaxUses(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= PARTY_LIMITS.inviteMaxUses
  );
}
