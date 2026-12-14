import {
  resolveCharacterSystemId,
  type CharacterSystemSource,
} from './character-system-meta';
import { getGameModule, type AnyGameModule } from './registry';

/**
 * ─── LANDMARK: CHARACTER SYSTEM RESOLUTION ────────────────────────────────
 * Мост между листом и реестром для UI: по `systemId` вернуть модуль и
 * i18n-ключи названий.
 *
 * `systemId` — единственный дискриминант листа: ядро не хардкодит имена игр и
 * не угадывает редакцию по старым полям. Неизвестный или отсутствующий
 * `systemId` означает `plugin_missing`: лист открывается только на чтение.
 */
export type { CharacterSystemSource } from './character-system-meta';
export {
  resolveCharacterSystemId,
  resolveSheetReadOnly,
  type SheetReadOnlyState,
} from './character-system-meta';

export function getCharacterModule(
  character: CharacterSystemSource,
): AnyGameModule | undefined {
  const systemId = resolveCharacterSystemId(character);
  return systemId ? getGameModule(systemId) : undefined;
}
