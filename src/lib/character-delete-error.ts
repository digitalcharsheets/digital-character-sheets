import type { TranslationKey } from '@/lib/i18n/keys';

/**
 * ─── LANDMARK: CHARACTER DELETE FAILURE ─────────────────────────────────────
 * `DELETE /api/characters/[id]` переносит лист в корзину и отвечает машинным
 * `reason`. Не все отказы означают «не удалилось»: при 404 листа на сервере
 * уже нет (цель достигнута), при 401 нужен повторный вход. Пользователю
 * остальных причин не видно, поэтому у них один текст — как в
 * `emailAddError`, чтобы UI не показывал сырой код.
 */
export type CharacterDeleteFailure =
  | { kind: 'gone' }
  | { kind: 'session' }
  | { kind: 'error'; messageKey: TranslationKey };

export function characterDeleteFailure(
  status: number,
  reason: unknown,
): CharacterDeleteFailure {
  if (status === 404 || reason === 'not_found') return { kind: 'gone' };
  if (status === 401 || reason === 'unauthorized') return { kind: 'session' };
  return { kind: 'error', messageKey: 'common.trashFailed' };
}
