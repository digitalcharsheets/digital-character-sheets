import { describe, expect, it } from 'vitest';

import type { GameExportConfig } from '@/games/types';

import { createSandboxDemo } from '../../demo';
import { buildSandboxExcelSections } from '../../excel';
import { buildSandboxPortableJson } from '../../export';
import type { SandboxCharacter } from '../../types';

/**
 * ─── LANDMARK: SANDBOX EXPORT TESTS ──────────────────────────────────────
 * Экспорт — данные для переноса: он не тащит `id`/`userId`, уважает секции
 * `GameExportConfig` и отдаёт коллекции целиком. Excel проверяется на том же
 * демо, чтобы вторая реализация не разошлась с JSON.
 */
const FULL: GameExportConfig = {
  includeBasicInfo: true,
  includeStats: true,
  includeCombat: true,
  includeEquipment: true,
  includeInventory: true,
  includeSpells: true,
  includeNarrative: true,
  includeProgression: true,
  includeCompanions: true,
  includeQuestLog: true,
  includeCustomHouseRules: true,
};

const translate = (key: string) => `[${key}]`;

describe('sandbox: экспорт', () => {
  const demo = createSandboxDemo() as SandboxCharacter;

  it('переносит коллекции, опыт и состояния без служебных полей', () => {
    const json = buildSandboxPortableJson(demo, FULL);
    expect(json).toMatchObject({
      name: 'Sandbox Hero',
      rank: 'Veteran',
      origin: 'Frontier world',
      role: 'Scout',
      total: 65,
    });
    expect(json.items).toHaveLength(3);
    expect(json.purchases).toHaveLength(2);
    expect(json.conditions).toHaveLength(1);
    expect(json.xp).toEqual({ earned: 500, spent: 125 });
    expect(json).not.toHaveProperty('id');
    expect(json).not.toHaveProperty('userId');
  });

  it('уважает выключенные секции', () => {
    const json = buildSandboxPortableJson(demo, {
      ...FULL,
      includeInventory: false,
      includeProgression: false,
      includeCombat: false,
    });
    expect(json).not.toHaveProperty('items');
    expect(json).not.toHaveProperty('purchases');
    expect(json).not.toHaveProperty('conditions');
    expect(json.name).toBe('Sandbox Hero');
  });

  it('Excel повторяет те же данные и переводит коды', () => {
    const sections = buildSandboxExcelSections(demo, FULL, translate);
    const titles = sections.map((section) => section.title);
    expect(titles).toContain('[sandbox.items]');
    expect(titles).toContain('[sandbox.progression]');
    expect(titles).toContain('[sandbox.journal]');

    const items = sections.find(
      (section) => section.title === '[sandbox.items]',
    );
    expect(items?.rows).toHaveLength(3);
    expect(items?.rows[0][3]).toBe('[sandbox.statusCarried]');

    const journal = sections.find(
      (section) => section.title === '[sandbox.journal]',
    );
    expect(journal?.rows[0][1]).toBe('[sandbox.kindAdvance]');
  });
});
