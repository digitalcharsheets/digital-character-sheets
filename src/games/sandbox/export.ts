import type { GameExportConfig } from '@/games/types';

import type { SandboxCharacter } from './types';

/**
 * Переносимый JSON плагина: поля листа без служебных (`id`, `userId`,
 * timestamps). Набор секций повторяет `GameExportConfig`, поэтому выгрузка
 * «только характеристики» не тащит журнал, а полная — не теряет коллекции.
 *
 * Коды (`carried`, `advance`, `injury`) остаются кодами: JSON — данные для
 * импорта, а подписи к ним строит словарь на другом конце.
 */
export function buildSandboxPortableJson(
  character: SandboxCharacter,
  config: GameExportConfig,
): Record<string, unknown> {
  const json: Record<string, unknown> = { name: character.name };
  if (config.includeBasicInfo) {
    json.rank = character.rank;
    json.origin = character.origin;
    json.role = character.role;
    json.total = character.total;
    json.manualTotal = character.manualTotal;
  }
  if (config.includeStats) json.stats = character.stats;
  if (config.includeInventory) {
    json.items = character.items;
    json.carryWeight = character.carryWeight;
  }
  if (config.includeCombat) json.conditions = character.conditions;
  if (config.includeProgression) {
    json.xp = character.xp;
    json.xpFree = character.xpFree;
    json.purchases = character.purchases;
  }
  if (config.includeNarrative) {
    json.notes = character.notes;
    json.noteTabs = character.noteTabs;
  }
  if (config.includeCompanions && character.companion) {
    json.companion = character.companion;
  }
  return json;
}
