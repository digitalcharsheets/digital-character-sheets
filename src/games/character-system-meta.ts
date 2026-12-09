import type { PluginAlias } from './plugin-api';
import { getPluginManifest, listPluginManifests } from './plugin-manifests';
import type { SystemId } from './types';

/**
 * ─── LANDMARK: CHARACTER SYSTEM META ──────────────────────────────────────
 * Разрешение legacy-листа по алиасам манифестов без загрузки движка. Нужно
 * шапке и первым кадрам: им достаточно `systemId`, а не модуля/схемы.
 */

export interface CharacterSystemSource {
  systemId?: string;
  gameSystem?: string;
  /** Legacy 1e/2e marker: используется только до миграции v2. */
  edition?: string;
}

function aliasMatches(
  alias: PluginAlias,
  source: CharacterSystemSource,
): boolean {
  if (
    alias.gameSystem !== undefined &&
    alias.gameSystem !== source.gameSystem
  ) {
    return false;
  }
  if (alias.edition !== undefined && alias.edition !== source.edition) {
    return false;
  }
  return alias.gameSystem !== undefined || alias.edition !== undefined;
}

function aliasSpecificity(alias: PluginAlias): number {
  return (
    (alias.gameSystem !== undefined ? 1 : 0) +
    (alias.edition !== undefined ? 1 : 0)
  );
}

/** Разрешить legacy-лист по алиасам манифестов (без движка). */
export function resolveLegacySystemId(
  source: CharacterSystemSource,
): SystemId | undefined {
  let best: { id: SystemId; score: number } | undefined;
  for (const manifest of listPluginManifests()) {
    for (const alias of manifest.aliases ?? []) {
      if (!aliasMatches(alias, source)) continue;
      const score = aliasSpecificity(alias);
      if (!best || score > best.score) {
        best = { id: manifest.id, score };
      }
    }
  }
  return best?.id;
}

/** Разрешить `systemId` листа: явный id или legacy-алиас (без движка). */
export function resolveCharacterSystemId(
  character: CharacterSystemSource,
): SystemId | undefined {
  if (character.systemId) {
    return getPluginManifest(character.systemId)
      ? character.systemId
      : undefined;
  }
  return resolveLegacySystemId(character);
}
