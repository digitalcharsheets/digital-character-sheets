import { describe, expect, it } from 'vitest';

import { getGamePlugin } from '@/games/registry';
import { normalizeCharacterRecord } from '@/lib/character-version';

import { hasPlugin, makeCharacter } from '@tests/support';

/**
 * ─── LANDMARK: CHARACTER MIGRATION v2 TESTS ────────────────────────────────
 * Правила миграции:
 *   • dnd5e / dh1 / dh2 по `systemId`, legacy — по `gameSystem` + `edition`;
 *   • dh1 без influence/fatigue2nd, dh2 без fatigue1st;
 *   • значения чужой редакции не теряются: hybrid/конфликты → notes;
 *   • повторный прогон идемпотентен, файлы новее v2 не трогаем.
 *
 * Сценарии конкретной редакции помечены `runIf`: если её нет в сборке
 * (редакцию удалили), они пропускаются, а не валят host-слой.
 */

function normalize(raw: any) {
  return normalizeCharacterRecord(raw);
}

function dhWithStats(overrides: Record<string, unknown> = {}) {
  // Legacy-лист не объявляет `systemId` — его разрешают поля игры.
  const base = makeCharacter('dh1', {
    systemId: undefined,
    schemaVersion: 2,
    ...overrides,
  });
  return base;
}

describe('миграция листа v2: редакции', () => {
  it('D&D: v2-лист мигрирует до текущей версии, поля сохраняются', () => {
    const original = makeCharacter('dnd5e', {
      systemId: undefined,
      schemaVersion: 2,
      alignment: 'True Neutral',
    });
    const { character, changed, issues } = normalize(original);

    expect(changed).toBe(true);
    expect(issues).toEqual([]);
    // 2 → 3: необязательные поля аддитивны, мировоззрение канонизируется.
    expect(character.schemaVersion).toBeGreaterThan(2);
    expect((character as any).systemId).toBe('dnd5e');
    expect((character as any).alignment).toBe('Neutral');
    expect(character.name).toBe(original.name);
    expect(character.gameSystem).toBe('Dungeons & Dragons');
  });

  it('dh без edition не угадывается: лист остаётся как есть', () => {
    const legacy = dhWithStats({
      stats: { ...makeCharacter('dh1').stats, influence: 30 },
      statUpgrades: {
        ...makeCharacter('dh1').statUpgrades,
        influence: [false, false, false, false],
      },
    });
    const { character, issues, changed } = normalize(legacy);
    const dh = character as any;

    // Редакция не угадывается: файл остаётся нетронутым, страница покажет
    // read-only с причиной `plugin_missing` (ADR 0004).
    expect(changed).toBe(false);
    expect(dh.systemId).toBeUndefined();
    expect(issues.join(' ')).toContain('не удалось определить редакцию');
  });

  it("dh edition '1st' → dh1, значения характеристик сохраняются", () => {
    const legacy = dhWithStats({ edition: '1st' });
    const { character } = normalize(legacy);
    const dh = character as any;

    expect(dh.systemId).toBe('dh1');
    expect(dh.stats.weaponSkill).toBe(legacy.stats.weaponSkill);
    expect(dh.stats.intelligence).toBe(legacy.stats.intelligence);
  });

  it.runIf(hasPlugin('dh2'))(
    "dh edition '2nd' → dh2: influence и fatigue2nd остаются",
    () => {
      const legacy = dhWithStats({
        edition: '2nd',
        stats: { ...makeCharacter('dh1').stats, influence: 30 },
        statUpgrades: {
          ...makeCharacter('dh1').statUpgrades,
          influence: [false, false, false, false],
        },
        fatigue2nd: { current: 2, notes: 'second edition' },
      });
      const { character } = normalize(legacy);
      const dh = character as any;

      expect(dh.systemId).toBe('dh2');
      expect(dh.stats.influence).toBe(legacy.stats.influence);
      // Ступеней в 2e пять: четвертый флаг DH1-листа сохраняется, пятый — false.
      expect(dh.statUpgrades.influence).toEqual([
        false,
        false,
        false,
        false,
        false,
      ]);
      expect(dh.fatigue2nd).toEqual({ current: 2, notes: 'second edition' });
      expect(dh.fatigue1st).toBeUndefined();
    },
  );

  it.runIf(hasPlugin('dh2'))(
    'dh2: значимая fatigue1st сохраняется в notes, поле удаляется',
    () => {
      const legacy = dhWithStats({
        edition: '2nd',
        fatigue1st: { current: 3, notes: 'first edition fatigue' },
      });
      const { character, issues } = normalize(legacy);
      const dh = character as any;

      expect(dh.fatigue1st).toBeUndefined();
      expect(dh.notes).toContain('[migration v2]');
      expect(dh.notes).toContain('усталость 1-й редакции');
      expect(issues.join(' ')).toContain('fatigue1st');
    },
  );

  it("edition '1st' → dh1, конфликтующие 2e-значения уходят в notes и отчёт", () => {
    const legacy = dhWithStats({
      edition: '1st',
      stats: { ...makeCharacter('dh1').stats, influence: 42 },
      statUpgrades: {
        ...makeCharacter('dh1').statUpgrades,
        influence: [true, false, false, false],
      },
      statNotes: { influence: 'peer of the Ordo' },
      fatigue2nd: { current: 4, notes: 'second edition' },
    });
    const { character, issues } = normalize(legacy);
    const dh = character as any;

    expect(dh.systemId).toBe('dh1');
    expect(dh.stats.influence).toBeUndefined();
    expect(dh.fatigue2nd).toBeUndefined();
    expect(dh.notes).toContain('[migration v2]');
    expect(dh.notes).toContain('influence=42');
    expect(dh.notes).toContain('fatigue2nd');
    expect(dh.notes).toContain('peer of the Ordo');
    expect(issues.join(' ')).toContain('dh1: поля 2e перенесены');
    // Общие поля сохраняются (приоритет 1e для общих значений).
    expect(dh.stats.toughness).toBe(legacy.stats.toughness);
  });

  it('явный systemId имеет приоритет над legacy gameSystem/edition', () => {
    const legacy = dhWithStats({
      systemId: 'dh2',
      edition: '1st',
    });
    const { character } = normalize(legacy);
    expect((character as any).systemId).toBe('dh2');
  });
});

describe('миграция листа v2: идемпотентность и границы', () => {
  it('второй прогон ничего не меняет и не дублирует notes', () => {
    const legacy = dhWithStats({
      edition: '1st',
      stats: { ...makeCharacter('dh1').stats, influence: 42 },
      fatigue2nd: { current: 4 },
    });
    const first = normalize(legacy);
    const second = normalize(first.character as any);

    expect(first.changed).toBe(true);
    expect(second.changed).toBe(false);
    expect(second.issues).toEqual([]);
    const markerCount = (
      (second.character as any).notes.match(/\[migration v2\]/g) || []
    ).length;
    expect(markerCount).toBe(1);
  });

  it('уже v2-лист не меняется', () => {
    const first = normalize(makeCharacter('dh1', { edition: '2nd' }));
    const raw = first.character as any;
    const second = normalize(raw);
    expect(second.changed).toBe(false);
    expect(second.character).toEqual(raw);
  });

  it('файл новее поддерживаемой версии не трогаем', () => {
    const current = getGamePlugin('dnd5e')?.manifest.schemaVersion ?? 1;
    const newer = current + 1;
    const raw = makeCharacter('dnd5e', { schemaVersion: newer });
    const result = normalize(raw);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('новее поддерживаемой');
    expect(result.character.schemaVersion).toBe(newer);
  });

  it('неизвестная система не помечается v2', () => {
    const result = normalize({ id: 'x', name: 'X', gameSystem: 'Unknown' });
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('не удалось определить редакцию');
  });

  it('навыкам DH добавляется обязательный plus30=false', () => {
    const legacy = dhWithStats({
      edition: '1st',
      skills: [
        {
          id: 's1',
          name: 'Awareness',
          notes: '',
          type: 'basic',
          training: { skilled: true, plus10: false, plus20: false },
        },
      ],
    });
    const { character } = normalize(legacy);
    expect((character as any).skills[0].training).toEqual({
      skilled: true,
      plus10: false,
      plus20: false,
      plus30: false,
    });
  });
});
