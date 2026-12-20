/**
 * ─── LANDMARK: READONLY SHEET GUARD ─────────────────────────────────────────
 * Правило, по которому гостевой/столовый read-only лист решает, какую кнопку
 * внутри листа можно нажимать. Вынесено из `SharedSheetView`, чтобы правило
 * проверялось юнитом без DOM и не обрастало исключениями по именам игр.
 *
 * Читающие контролы (раскрытия, поповеры, диалоги, вкладки) остаются
 * активными; редактирующие (поля, переключатели значений, быстрые действия,
 * выборы) блокируются. По умолчанию кнопка внутри листа считается
 * редактирующей: новая читающая кнопка обязана явно пометить себя
 * `data-readonly-allow` либо получить ARIA-семантику раскрытия/поповера.
 * Это важнее старой эвристики по `data-testid`: забытый `collapse-*` больше
 * не открывает кнопку, а забытый маркер не делает редактирующую кнопку
 * активной.
 *
 * `data-readonly-block` — явный запрет для кнопки, которая по ARIA выглядит
 * читающей (например, Select-триггер с `aria-expanded`): блокировка сильнее
 * любого разрешения.
 *
 * Маркеры ставят компоненты, а DOM-страж `SharedSheetView` применяет их к
 * листу и порталам Radix.
 */

/** Читающая кнопка: можно нажимать в гостевом/столовом листе. */
export const READONLY_ALLOW_ATTR = 'data-readonly-allow';
/** Редактирующая кнопка с ARIA-раскрытием: блокировать несмотря на маркеры. */
export const READONLY_BLOCK_ATTR = 'data-readonly-block';
/** Заблокированная стражем кнопка; на неё опирается стиль `.readonly`. */
export const READONLY_DISABLED_ATTR = 'data-readonly-disabled';
/** Поле ввода, заблокированное стражем; стиль отличает его от активного. */
export const READONLY_LOCKED_ATTR = 'data-readonly-locked';

interface ReadOnlyButtonState {
  /** `role` кнопки: `tab` и `combobox` различаются по смыслу. */
  role: string | null;
  /** Есть ли `aria-expanded` — триггер раскрытия (Collapsible/Accordion). */
  isExpanded: boolean;
  /** Есть ли `aria-haspopup` — триггер поповера/меню/диалога. */
  hasPopup: boolean;
  /** Явное разрешение читающей кнопки. */
  allow: boolean;
  /** Явный запрет редактирующей кнопки. */
  block: boolean;
}

/** Единственное место, где решается судьба кнопки внутри read-only листа. */
export function isReadOnlySafeButton(state: ReadOnlyButtonState): boolean {
  if (state.block) return false;
  if (state.allow) return true;
  // Select-триггер тоже `aria-expanded`, но это редактор значения, а не
  // раскрытие текста: в гостевом листе он обязан быть недоступен.
  if (state.role === 'combobox') return false;
  if (state.role === 'tab') return true;
  if (state.isExpanded || state.hasPopup) return true;
  return false;
}
