import type { Character } from './types';

/**
 * ─── LANDMARK: CHARACTER CONFLICT ──────────────────────────────────────────
 * `If-Match` по `rev`: клиент присылает версию, на которой сделана правка, а
 * сервер сравнивает её с той, что лежит в файле под per-sheet lock. Это
 * закрывает «тихую перезапись»: две вкладки больше не затирают правки друг
 * друга, вторая получает `409 rev_mismatch` и текущий лист.
 *
 * Формат заголовка и разбор живут в storage/shared (`parseIfMatch`,
 * `formatIfMatch`, `matchesIfMatch`): тем же форматом пользуются стол,
 * документ, гранты и сцена. Здесь остаётся только ошибка конфликта листа;
 * прежние имена экспортов — реэкспорты до конца волны.
 */

export {
  matchesIfMatch,
  parseIfMatch as parseIfMatchHeader,
  type IfMatch,
} from '@/lib/storage/shared';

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
