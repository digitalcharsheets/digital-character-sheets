import {
  copyDefinedFields,
  mergeShallow,
  NARRATIVE_FIELDS,
  type MergeSource,
  type MergeTarget,
} from '@/games/shared/merge';
import type { GameExportConfig } from '@/games/types';

import { deriveSandbox } from './derive';
import type { SandboxCharacter } from './types';

/**
 * ─── LANDMARK: EXAMPLE MERGE ───────────────────────────────────────────────
 * Слияние импортированных данных в лист песочницы. Цель и источник уже
 * нормализованы хостом и относятся к одной редакции, поэтому модулю остаётся
 * перенести свои поля по секциям `GameExportConfig`.
 *
 * Коллекции переносятся целиком, как и остальные разделы: импорт — это замена
 * раздела, а не построчное слияние (у строк свои id, и «объединить по id»
 * дало бы дубли). `xp` — объект, поэтому его поля сливаются поверх.
 *
 * Производные поля (`total`, `carryWeight`, `xpFree`) из источника не
 * копируются: после слияния их пересчитывает `deriveSandbox`, иначе итог
 * разошёлся бы с данными.
 *
 * Требование контракта (SDK v1): `merge` есть у каждого плагина — иначе
 * импорт ветвится по игре в ядре.
 */

const BASIC_FIELDS = ['name', 'rank', 'origin', 'role'] as const;
const STATS_FIELDS = ['manualTotal'] as const;
const COLLECTION_INVENTORY = ['items'] as const;
const COLLECTION_PROGRESSION = ['purchases'] as const;
const COLLECTION_COMBAT = ['conditions'] as const;

export function mergeSandboxData(
  target: SandboxCharacter,
  source: Readonly<Record<string, unknown>>,
  config: GameExportConfig,
): SandboxCharacter {
  const merged = { ...(target as unknown as MergeTarget) };
  const src = source as MergeSource;

  if (config.includeBasicInfo) {
    copyDefinedFields(merged, src, BASIC_FIELDS);
  }
  if (config.includeStats) {
    mergeShallow(merged, src, 'stats');
    copyDefinedFields(merged, src, STATS_FIELDS);
  }
  if (config.includeInventory) {
    copyDefinedFields(merged, src, COLLECTION_INVENTORY);
  }
  if (config.includeCombat) {
    copyDefinedFields(merged, src, COLLECTION_COMBAT);
  }
  if (config.includeProgression) {
    mergeShallow(merged, src, 'xp');
    copyDefinedFields(merged, src, COLLECTION_PROGRESSION);
  }
  if (config.includeNarrative) {
    copyDefinedFields(merged, src, NARRATIVE_FIELDS);
  }
  if (config.includeCompanions) {
    copyDefinedFields(merged, src, ['companion']);
  }

  return deriveSandbox(merged as unknown as SandboxCharacter);
}
