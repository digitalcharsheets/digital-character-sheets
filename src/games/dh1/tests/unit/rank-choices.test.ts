import { describe, expect, it } from 'vitest';

import {
  rankForCharacter,
  rankStateForCharacter,
} from '@/games/dh1/dark-heresy-ranks';
import { createDh1Defaults } from '@/games/dh1/defaults';
import { buildDh1PortableJson } from '@/games/dh1/export';
import { dh1History } from '@/games/dh1/history';
import { normalizeDh1 } from '@/games/dh1/normalize';
import { dh1CharacterSchema } from '@/games/dh1/schema';
import { DH1_SCHEMA_VERSION } from '@/games/dh1/schema-version';
import { getGameModule } from '@/games/registry';
import type { GameExportConfig } from '@/games/types';
import { normalizeCharacterRecord } from '@/lib/characters';
import { translations } from '@/lib/i18n/translations';

import rawManifest from '../../plugin.json';

/**
 * ─── LANDMARK: DH1 RANK CHOICES ──────────────────────────────────────────
 * Выбор развилки — одна запись `rankChoices`: id узла-развилки → id
 * выбранного узла. Это единственный источник истины для графа: прежних
 * `advancedPath`/`alternatePath` в листе больше нет.
 *
 * Здесь же проверяется поведение выбора: стандарт по умолчанию, запирание,
 * сохранение выбора при падении опыта и отказ от устаревшей альтернативы.
 */

const SCHOLAR = 'dh1/core/rank/adept-scholar';
const SCRIBE = 'dh1/core/rank/adept-scribe';
const INDITOR = 'dh1/core/rank/adept-inditor';
const CHIRURGEON = 'dh1/core/rank/adept-chirurgeon';
const COMPTROLLER = 'dh1/core/rank/adept-comptroller';
const LEXOGRAPHER = 'dh1/core/rank/adept-lexographer';
const VETERAN = 'dh1/core/rank/guardsman-veteran';
const SCOUT = 'dh1/core/rank/guardsman-scout';

const EXPORT_PROGRESSION: GameExportConfig = {
  includeBasicInfo: false,
  includeStats: false,
  includeCombat: false,
  includeEquipment: false,
  includeInventory: false,
  includeSpells: false,
  includeNarrative: false,
  includeProgression: true,
  includeCompanions: false,
  includeQuestLog: false,
  includeCustomHouseRules: false,
};

function sheet(overrides: Record<string, unknown> = {}) {
  return {
    ...createDh1Defaults({ careerPath: 'Adept' }),
    id: 'dh1-choices',
    userId: 'user-test',
    ...overrides,
  } as unknown as Record<string, unknown>;
}

describe('DH1: baseline версии и карта выборов', () => {
  it('манифест на baseline: версия 11 и пустая цепочка миграций', () => {
    expect(DH1_SCHEMA_VERSION).toBe(11);
    expect(rawManifest.schemaVersion).toBe(11);
    expect(rawManifest.migrations).toEqual([]);
    expect(getGameModule('dh1')?.schemaVersion).toBe(11);
    expect('migrations' in (getGameModule('dh1') ?? {})).toBe(false);
  });

  it('normalize добавляет пустую карту, не угадывая пути', () => {
    const withoutChoices = sheet();
    delete withoutChoices.rankChoices;
    const { character } = normalizeDh1(withoutChoices as never);

    expect(character.rankChoices).toEqual({});
    expect(character).not.toHaveProperty('advancedPath');
    expect(character).not.toHaveProperty('alternatePath');
  });

  it('normalize не трогает уже записанную карту', () => {
    const existing = { [SCHOLAR]: LEXOGRAPHER };
    const { character } = normalizeDh1(
      sheet({ rankChoices: existing }) as never,
    );
    expect(character.rankChoices).toEqual(existing);
  });

  it('схема принимает карту и отвергает нечисловые значения', () => {
    const valid = sheet({ rankChoices: { [SCHOLAR]: COMPTROLLER } });
    expect(() => dh1CharacterSchema.parse(valid)).not.toThrow();
    expect(() =>
      dh1CharacterSchema.parse(sheet({ rankChoices: { [SCHOLAR]: 1 } })),
    ).toThrow();
  });

  it('чтение текущего листа сохраняет rankChoices', () => {
    const { character } = normalizeCharacterRecord(
      sheet({ rankChoices: { [SCHOLAR]: COMPTROLLER } }),
    );
    const cast = character as unknown as Record<string, unknown>;

    expect(cast.schemaVersion).toBe(DH1_SCHEMA_VERSION);
    expect(cast.rankChoices).toEqual({ [SCHOLAR]: COMPTROLLER });
  });

  it('лист старой версии не переносится и остаётся как есть', () => {
    const old = sheet({
      schemaVersion: 10,
      rankChoices: { [SCHOLAR]: COMPTROLLER },
    });
    const result = normalizeCharacterRecord(old);
    const cast = result.character as unknown as Record<string, unknown>;

    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('ниже минимальной');
    expect(cast.schemaVersion).toBe(10);
    expect(cast.rankChoices).toEqual({ [SCHOLAR]: COMPTROLLER });
  });
});

describe('DH1: выбор развилки в rankChoices', () => {
  it('выбор ветки ведёт по её рангам', () => {
    expect(
      rankForCharacter({
        careerPath: 'Adept',
        totalExpSpent: 7000,
        rankChoices: { [SCHOLAR]: COMPTROLLER },
      }),
    ).toBe('Comptroller');
    expect(
      rankForCharacter({
        careerPath: 'Adept',
        totalExpSpent: 2500,
        rankChoices: { [SCRIBE]: CHIRURGEON },
      }),
    ).toBe('Chirurgeon');
  });

  it('явный стандартный выбор запирает развилку', () => {
    const state = rankStateForCharacter({
      careerPath: 'Adept',
      totalExpSpent: 2500,
      rankChoices: { [SCRIBE]: INDITOR },
    });

    expect(state.node?.name).toBe('Inditor');
    expect(state.fork).toBeNull();
    expect(state.pendingFork).toBeNull();
  });

  it('альтернатива предлагается, пока открыт её диапазон', () => {
    const state = rankStateForCharacter({
      careerPath: 'Adept',
      totalExpSpent: 2500,
    });

    expect(state.node?.name).toBe('Inditor');
    expect(state.fork).toEqual({
      nodeId: SCRIBE,
      options: expect.any(Array),
      required: false,
    });
    // Встроенная альтернатива Chirurgeon — часть core-8; остальные
    // альтернативные ранги проверяет alternatives.test.ts.
    expect(
      state.fork?.options
        .filter((node) => !node.gmApproval)
        .map((node) => node.name)
        .sort(),
    ).toEqual(['Chirurgeon', 'Inditor']);
  });

  it('после диапазона альтернатива не предлагается', () => {
    const state = rankStateForCharacter({
      careerPath: 'Adept',
      totalExpSpent: 3200,
    });

    expect(state.node?.name).toBe('Scholar');
    // Chirurgeon больше не предлагается; развилки других альтернатив живут
    // на своих рангах и к этомуAssertion не относятся.
    expect(state.fork?.options.some((node) => node.name === 'Chirurgeon')).toBe(
      false,
    );
  });

  it('обязательная развилка без выбора блокирует ранг', () => {
    const state = rankStateForCharacter({
      careerPath: 'Guardsman',
      totalExpSpent: 7000,
    });

    expect(state.node?.name).toBe('Veteran');
    expect(state.pendingFork).toBe(VETERAN);
    expect(state.fork?.required).toBe(true);
    expect(state.options.map((node) => node.name).sort()).toEqual([
      'Assault Veteran',
      'Lieutenant',
      'Scout',
    ]);
  });

  it('выбор обязательной развилки снимает ожидание', () => {
    const state = rankStateForCharacter({
      careerPath: 'Guardsman',
      totalExpSpent: 7000,
      rankChoices: { [VETERAN]: SCOUT },
    });

    expect(state.node?.name).toBe('Scout');
    expect(state.pendingFork).toBeNull();
  });

  it('падение опыта не стирает выбор', () => {
    const character = {
      careerPath: 'Guardsman',
      totalExpSpent: 5000,
      rankChoices: { [VETERAN]: SCOUT },
    };
    const state = rankStateForCharacter(character);

    expect(state.node?.name).toBe('Veteran');
    // Выбранный Scout неактивен по опыту и не переспрашивается; развилка на
    // 5000 — это альтернативы ранга 5, не Scout.
    expect(state.options.some((node) => node.name === 'Scout')).toBe(false);
    expect(state.pendingFork).toBeNull();
    expect(character.rankChoices).toEqual({ [VETERAN]: SCOUT });
  });
});

describe('DH1: экспорт и история выборов', () => {
  it('JSON-экспорт включает rankChoices', () => {
    const json = buildDh1PortableJson(
      {
        ...createDh1Defaults({ careerPath: 'Adept' }),
        rankChoices: { [SCHOLAR]: COMPTROLLER },
      } as never,
      EXPORT_PROGRESSION,
    );

    expect(json.rankChoices).toEqual({ [SCHOLAR]: COMPTROLLER });
  });

  it('история показывает выбранные пути подписями узлов', () => {
    const t = (key: string) => translations.en[key] ?? key;
    const label = dh1History.formatValue?.(
      'rankChoices',
      { [SCHOLAR]: COMPTROLLER, [SCRIBE]: CHIRURGEON },
      t,
    );

    expect(label).toBe('Comptroller, Chirurgeon');
  });

  it('история подписывает и альтернативный ранг по id узла', () => {
    const t = (key: string) => translations.en[key] ?? key;
    const label = dh1History.formatValue?.(
      'rankChoices',
      {
        'dh1/core/rank/guardsman-guard':
          'dh1/ih/rank/alt-feral-warrior/guardsman-guard',
      },
      t,
    );

    expect(label).toBe('Feral Warrior');
  });
});
