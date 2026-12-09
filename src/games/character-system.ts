import {
  resolveCharacterSystemId,
  type CharacterSystemSource,
} from './character-system-meta';
import { listGameDefinitions } from './games';
import {
  getGameModule,
  listGameModulesForGame,
  type AnyGameModule,
} from './registry';
import type { GameDefinition } from './types';

/**
 * ─── LANDMARK: CHARACTER SYSTEM RESOLUTION ────────────────────────────────
 * Мост между листом и реестром для UI: по `systemId` (или legacy
 * `gameSystem`/`edition`) вернуть модуль и i18n-ключи названий.
 *
 * С этапа 2 ядро не хардкодит «Dungeons & Dragons»/«Dark Heresy»: legacy-имена
 * объявляет сам плагин в `plugin.json#aliases`, а разрешение — это выбор
 * самого специфичного совпадения. Чем больше полей совпало, тем выше
 * приоритет: `{gameSystem, edition: '2nd'}` выигрывает у `{gameSystem}`.
 */
export type { CharacterSystemSource } from './character-system-meta';
export {
  resolveCharacterSystemId,
  resolveLegacySystemId,
  resolveSheetReadOnly,
  type SheetReadOnlyState,
} from './character-system-meta';

export function getCharacterModule(
  character: CharacterSystemSource,
): AnyGameModule | undefined {
  const systemId = resolveCharacterSystemId(character);
  return systemId ? getGameModule(systemId) : undefined;
}

export interface CatalogGame {
  game: GameDefinition;
  editions: readonly AnyGameModule[];
}

/** Игры и их редакции в порядке показа (шаг 1–2 мастера создания). */
export function listCatalog(): CatalogGame[] {
  return listGameDefinitions().map((game) => ({
    game,
    editions: listGameModulesForGame(game.id),
  }));
}
