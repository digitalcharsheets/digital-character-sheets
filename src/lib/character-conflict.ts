import type { Character } from './types';

/**
 * ─── LANDMARK: CHARACTER CONFLICT ──────────────────────────────────────────
 * `If-Match` по `rev`: клиент присылает версию, на которой сделана правка, а
 * сервер сравнивает её с той, что лежит в файле под per-sheet lock. Это
 * закрывает «тихую перезапись»: две вкладки больше не затирают правки друг
 * друга, вторая получает `409 rev_mismatch` и текущий лист.
 *
 * Формат заголовка — сильный валидатор `rev` в кавычках (`If-Match: "7"`),
 * как у обычного ETag; `*` означает «лист существует на момент записи».
 * Несколько значений через запятую допустимы: хватает совпадения любого.
 */

export type IfMatch = { any: true } | { revs: number[] };

/**
 * Разобрать `If-Match`. `null` — заголовок не по формату: роут отвечает
 * `400 invalid_if_match`, а не молча игнорирует защиту.
 */
export function parseIfMatchHeader(header: string): IfMatch | null {
  const tokens = header
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token !== '');
  if (tokens.length === 0) return null;
  // `*` — самостоятельное значение по RFC 9110; смешивать его с тегами
  // бессмысленно, поэтому не принимаем.
  if (tokens.includes('*')) {
    return tokens.length === 1 ? { any: true } : null;
  }
  const revs: number[] = [];
  for (const token of tokens) {
    const match = /^"(\d+)"$/.exec(token);
    if (!match) return null;
    revs.push(Number(match[1]));
  }
  return { revs };
}

export function matchesIfMatch(value: IfMatch, revision: number): boolean {
  return 'any' in value ? true : value.revs.includes(revision);
}

/** Запись отклонена: версия на диске не совпала с `If-Match`. */
export class RevisionMismatchError extends Error {
  readonly rev: number;
  readonly character: Character;

  constructor(rev: number, character: Character) {
    super(`Character revision ${rev} does not match If-Match`);
    this.name = 'RevisionMismatchError';
    this.rev = rev;
    this.character = character;
  }
}
