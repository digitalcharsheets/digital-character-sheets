import { resolveCharacterSystemId } from '@/games/character-system';
import type { NormalizeOptions } from '@/games/plugin-api';
import { getGameModule } from '@/games/registry';

import type { Character } from './types';

/**
 * ─── LANDMARK: CHARACTER SCHEMA NORMALIZATION ──────────────────────────────
 * Оркестратор нормализации листа: определить редакцию по `systemId`, взять
 * модуль из реестра и отдать работу плагину — `module.normalize`. Дефолты,
 * прокачка и канонизация значений живут в `src/games/<id>/normalize.ts`; ядро
 * не знает ни одной игры по имени.
 *
 * Чистая (без fs) функция: используется и серверным обходом файлов
 * (`character-schema.ts`), и чтением/записью, и клиентским импортом.
 *
 * Baseline: поддерживается только текущая версия схемы редакции. Файл без
 * `systemId`, с неизвестным плагином или другой версией схемы не
 * нормализуется и не переписывается — он возвращается как есть с issue;
 * старые версии переводит офлайн-скрипт до запуска рантайма.
 */

export interface ParsedCharacterRecord {
  character: Character;
  changed: boolean;
  issues: string[];
  /**
   * `true` — лист на текущей версии схемы и прошёл нормализацию; `false` —
   * файл оставлен без изменений (неизвестный плагин, старая/новая версия).
   */
  supported: boolean;
}

export function normalizeCharacterRecord(
  raw: Record<string, unknown>,
  options: NormalizeOptions = {},
): ParsedCharacterRecord {
  const character = { ...raw };
  const issues: string[] = [];
  const before = JSON.stringify(character);

  const declaredId =
    typeof character.systemId === 'string' ? character.systemId : undefined;
  const systemId = resolveCharacterSystemId({ systemId: declaredId });
  if (!systemId) {
    issues.push(
      declaredId
        ? `плагин "${declaredId}" не установлен; файл оставлен без изменений`
        : 'не удалось определить редакцию (нет systemId); файл оставлен без изменений',
    );
    return {
      character: character as unknown as Character,
      changed: false,
      issues,
      supported: false,
    };
  }

  const gameModule = getGameModule(systemId);
  if (!gameModule) {
    issues.push(
      `плагин "${systemId}" не загружен; файл оставлен без изменений`,
    );
    return {
      character: character as unknown as Character,
      changed: false,
      issues,
      supported: false,
    };
  }

  const targetVersion = gameModule.schemaVersion;
  const incomingVersion =
    typeof character.schemaVersion === 'number' ? character.schemaVersion : 0;
  if (incomingVersion > targetVersion) {
    issues.push(
      `schemaVersion ${incomingVersion} новее поддерживаемой ${targetVersion}; файл оставлен без изменений`,
    );
    return {
      character: character as unknown as Character,
      changed: false,
      issues,
      supported: false,
    };
  }
  if (incomingVersion < targetVersion) {
    issues.push(
      `schemaVersion ${incomingVersion} ниже минимальной ${targetVersion}; файл оставлен без изменений`,
    );
    return {
      character: character as unknown as Character,
      changed: false,
      issues,
      supported: false,
    };
  }

  if (typeof gameModule.normalize !== 'function') {
    issues.push(
      `плагин "${systemId}" не умеет нормализовать лист; файл оставлен без изменений`,
    );
    return {
      character: character as unknown as Character,
      changed: false,
      issues,
      supported: false,
    };
  }

  character.systemId = systemId;
  character.schemaVersion = targetVersion;

  const normalized = gameModule.normalize(character, options);
  issues.push(...(normalized.warnings ?? []));

  const result = {
    ...normalized.character,
    systemId,
    schemaVersion: targetVersion,
  } as unknown as Character;

  return {
    character: result,
    changed: JSON.stringify(result) !== before,
    issues,
    supported: true,
  };
}
