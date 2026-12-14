import { getPluginManifest } from './plugin-manifests';
import type { SystemId } from './types';

/**
 * ─── LANDMARK: CHARACTER SYSTEM META ──────────────────────────────────────
 * Разрешение редакции листа по `systemId` без загрузки движка. Нужно шапке и
 * первым кадрам: им достаточно `systemId`, а не модуля/схемы.
 *
 * `systemId` — единственный дискриминант: неизвестный или отсутствующий id
 * означает, что плагин не установлен, и лист открывается только на чтение.
 */

export interface CharacterSystemSource {
  systemId?: string;
}

/** Разрешить `systemId` листа по реестру манифестов (без движка). */
export function resolveCharacterSystemId(
  character: CharacterSystemSource,
): SystemId | undefined {
  if (!character.systemId) return undefined;
  return getPluginManifest(character.systemId) ? character.systemId : undefined;
}

/** Режим листа «только чтение»: плагин не установлен или отключён. */
export interface SheetReadOnlyState {
  readOnly: boolean;
  reason: 'plugin_missing' | 'disabled' | null;
}

/** Read-only статус по манифестам и списку отключённых — без движка. */
export function resolveSheetReadOnly(
  character: CharacterSystemSource,
  disabledIds: readonly string[],
): SheetReadOnlyState {
  const systemId = resolveCharacterSystemId(character);
  if (!systemId) return { readOnly: true, reason: 'plugin_missing' };
  if (disabledIds.includes(systemId)) {
    return { readOnly: true, reason: 'disabled' };
  }
  return { readOnly: false, reason: null };
}
