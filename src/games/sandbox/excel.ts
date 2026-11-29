import type {
  ExcelSection,
  ExportTranslate,
  GameExportConfig,
} from '@/games/types';

import {
  conditionKindKey,
  itemStatusKey,
  purchaseKindKey,
  translateOr,
} from './labels';
import type { SandboxCharacter } from './types';

/**
 * Excel-секции листа. Подписи — i18n-ключи, которые ядро переводит в момент
 * выгрузки; коды строк переводятся тем же слоем `labels`, что и история.
 * Второй реализации экспорта в плагине нет: и JSON, и Excel идут из одного
 * модуля.
 */
export function buildSandboxExcelSections(
  character: SandboxCharacter,
  config: GameExportConfig,
  translate: ExportTranslate,
): readonly ExcelSection[] {
  const sections: ExcelSection[] = [];
  const tr = (key: string, fallback: string) =>
    translateOr(translate, key, fallback);

  if (config.includeBasicInfo) {
    sections.push({
      title: tr('sandbox.infoSection', 'sandbox'),
      rows: [
        [tr('sandbox.rank', 'rank'), character.rank],
        [tr('sandbox.origin', 'origin'), character.origin],
        [tr('sandbox.role', 'role'), character.role],
        [tr('sandbox.total', 'total'), character.total],
        [tr('sandbox.manualTotal', 'manual'), character.manualTotal],
      ],
    });
  }
  if (config.includeStats) {
    sections.push({
      title: tr('sandbox.derivedSection', 'stats'),
      rows: [
        [tr('sandbox.stat.might', 'might'), character.stats.might],
        [tr('sandbox.stat.wits', 'wits'), character.stats.wits],
      ],
    });
  }
  if (config.includeInventory) {
    sections.push({
      title: tr('sandbox.items', 'items'),
      rows: character.items.map((item) => [
        item.name,
        item.qty,
        item.weight,
        tr(itemStatusKey(item.status), item.status),
      ]),
    });
  }
  if (config.includeCombat) {
    sections.push({
      title: tr('sandbox.conditions', 'conditions'),
      rows: character.conditions.map((condition) => [
        tr(conditionKindKey(condition.kind), condition.kind),
        condition.name,
        condition.severity ?? '',
        condition.effect ?? '',
      ]),
    });
  }
  if (config.includeProgression) {
    sections.push({
      title: tr('sandbox.progression', 'experience'),
      rows: [
        [tr('sandbox.xpEarned', 'earned'), character.xp.earned],
        [tr('sandbox.xpSpent', 'spent'), character.xp.spent],
        [tr('sandbox.xpFree', 'free'), character.xpFree],
      ],
    });
    sections.push({
      title: tr('sandbox.journal', 'journal'),
      rows: character.purchases.map((purchase) => [
        purchase.label,
        tr(purchaseKindKey(purchase.kind), purchase.kind),
        purchase.cost,
      ]),
    });
  }
  if (config.includeNarrative) {
    sections.push({
      title: tr('sandbox.notes', 'notes'),
      rows: [[character.notes]],
    });
  }
  if (config.includeCompanions && character.companion) {
    sections.push({
      title: tr('sandbox.companion', 'companion'),
      rows: [[character.companion.name, character.companion.kind]],
    });
  }
  return sections;
}
