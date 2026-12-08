/**
 * ─── LANDMARK: CHARACTER SAVE EVENTS ────────────────────────────────────────
 * Поток результатов сохранения листа для экранов, которые показывают
 * «сохранено» только после ответа сервера. Очередь сохранений живёт внутри
 * контекста персонажей, а массовый редактор — отдельная страница, поэтому
 * подтверждение идёт событием, а не через состояние контекста: иначе любой
 * экран перерисовывался бы на каждую правку любого листа.
 *
 * Подписчик получает `ok: false` после окончательной ошибки. Данные при этом
 * остаются в очереди, и повтор (тост или индикатор) может снова привести
 * к `ok: true` — поэтому «сохранено» выставляется только по последнему `ok`.
 */
export type CharacterSaveResultListener = (id: string, ok: boolean) => void;

const listeners = new Set<CharacterSaveResultListener>();

/** Подписаться на исходы сохранений; возвращает функцию отписки. */
export function subscribeCharacterSaveResults(
  listener: CharacterSaveResultListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Сообщить подписчикам, что батч правок подтверждён сервером или провалился. */
export function emitCharacterSaveResult(id: string, ok: boolean): void {
  for (const listener of listeners) listener(id, ok);
}
