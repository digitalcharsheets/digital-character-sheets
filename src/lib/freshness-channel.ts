/**
 * ─── LANDMARK: CHARACTERS CHANNEL ──────────────────────────────────────────
 * Мультиокно на одном устройстве: после сохранения/создания/удаления/архива
 * вкладка сообщает остальным окнам, что данные изменились, и они перечитывают
 * список или один лист. Сообщение несёт только тип, id и версию — не сам
 * лист: получатель решает, нужен ли ему запрос, и применяет тот же гейт
 * грязных форм, что и при возврате фокуса.
 *
 * Канал нативный (`BroadcastChannel`); там, где его нет, мультиокно тихо
 * живёт на опросе. Своё сообщение отправителю не приходит — эха нет по
 * устройству API.
 */

export const CHARACTERS_CHANNEL = 'dcs:characters';

export type CharacterChannelMessage =
  { type: 'list' } | { type: 'character'; id: string; rev?: number };

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Разобрать сообщение из канала. Всё, что не похоже на наш контракт
 * (чужая вкладка, старая версия, мусор), возвращает `null` и игнорируется.
 */
export function parseCharacterChannelMessage(
  raw: unknown,
): CharacterChannelMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  if (data.type === 'list') return { type: 'list' };
  if (
    data.type === 'character' &&
    typeof data.id === 'string' &&
    SAFE_ID.test(data.id)
  ) {
    return typeof data.rev === 'number' && Number.isFinite(data.rev)
      ? { type: 'character', id: data.id, rev: Math.trunc(data.rev) }
      : { type: 'character', id: data.id };
  }
  return null;
}
