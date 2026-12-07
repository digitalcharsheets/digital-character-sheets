import { describe, expect, it } from 'vitest';

import { createDh2Defaults } from '@/games/dh2/defaults';
import { buildDh2ExcelSections } from '@/games/dh2/excel';
import { dh2History } from '@/games/dh2/history';
import {
  buyPsyRating,
  canBuyPsyRating,
  formatPsyList,
  hasPsyData,
  isPsyker,
  parsePsyList,
  PSY_RATING_MAX,
  psyAdvanceState,
  psyRatingCost,
} from '@/games/dh2/psy';
import { statTotal } from '@/games/dh2/stats';
import type { GameExportConfig } from '@/games/types';

/**
 * ─── LANDMARK: DH2 PSY TESTS ──────────────────────────────────────────────
 * Пси 2e: цена следующего рейтинга `200 × новый` и покупка только у
 * персонажа с элитным улучшением «Псайкер» (рейтинг 1 он получает от
 * элитки, максимум — 10). Покупка пишется в ручной журнал опыта,
 * дисциплины/силы — свободный текст. Каналы листа (история, Excel) знают
 * новые значения.
 */

const translate = (key: string) => key;

const baseConfig: GameExportConfig = {
  includeBasicInfo: true,
  includeStats: false,
  includeCombat: false,
  includeEquipment: false,
  includeInventory: false,
  includeSpells: false,
  includeNarrative: false,
  includeProgression: false,
  includeCompanions: false,
  includeQuestLog: false,
  includeCustomHouseRules: false,
};

function draft() {
  return createDh2Defaults({ name: 'Psyker', homeWorld: 'hive-world' });
}

function psykerDraft(rating: number) {
  return {
    ...draft(),
    eliteAdvances: ['psyker'],
    psy: { rating, disciplines: [], powers: [] },
  };
}

describe('пси-рейтинг: цена и покупка', () => {
  it('200 × новый рейтинг', () => {
    expect(psyRatingCost(1)).toBe(200);
    expect(psyRatingCost(2)).toBe(400);
    expect(psyRatingCost(3)).toBe(600);
    expect(psyRatingCost(0)).toBe(0);
  });

  it('покупка поднимает рейтинг и пишет строку журнала', () => {
    const character = psykerDraft(1);
    const first = buyPsyRating(character, 'Psy rating', '2026-11-16T00:00:00Z');

    expect(first).toBeDefined();
    expect(first!.rating).toBe(2);
    expect(first!.cost).toBe(400);
    expect(first!.patch.psy).toEqual({
      rating: 2,
      disciplines: [],
      powers: [],
    });
    expect(first!.patch.totalExpSpent).toBe(400);
    expect(first!.patch.experienceLog).toHaveLength(1);
    expect(first!.patch.experienceLog[0]).toMatchObject({
      kind: 'psy-rating',
      ref: 'Psy rating 2',
      cost: 400,
      createdAt: '2026-11-16T00:00:00Z',
    });

    const afterFirst = { ...character, ...first!.patch };
    const second = buyPsyRating(
      afterFirst,
      'Psy rating',
      '2026-11-16T00:01:00Z',
    );
    expect(second).toBeDefined();
    expect(second!.rating).toBe(3);
    expect(second!.cost).toBe(600);
    expect(second!.patch.totalExpSpent).toBe(1000);
    expect(second!.patch.experienceLog.map((entry) => entry.cost)).toEqual([
      400, 600,
    ]);
    expect(second!.patch.experienceLog[1].id).not.toBe(
      second!.patch.experienceLog[0].id,
    );
  });

  it('не-псайкер рейтинг не покупает, но данные не теряются', () => {
    const character = draft();
    expect(isPsyker(character)).toBe(false);
    expect(canBuyPsyRating(character)).toBe(false);
    expect(psyAdvanceState(character)).toBe('not-psyker');
    expect(buyPsyRating(character, 'Psy rating')).toBeUndefined();

    // Заполненный старый лист без элитки остаётся видимым как памятка.
    expect(
      hasPsyData({
        ...character,
        psy: { rating: 2, disciplines: [], powers: [] },
      }),
    ).toBe(true);
    expect(hasPsyData(character)).toBe(false);
  });

  it('рейтинг 1 даёт элитка: с нуля покупки нет', () => {
    const character = psykerDraft(0);
    expect(psyAdvanceState(character)).toBe('no-rating');
    expect(buyPsyRating(character, 'Psy rating')).toBeUndefined();
  });

  it('потолок 10: 9→10 покупается, дальше нет', () => {
    const character = psykerDraft(PSY_RATING_MAX - 1);
    const purchase = buyPsyRating(character, 'Psy rating');
    expect(purchase).toBeDefined();
    expect(purchase!.rating).toBe(PSY_RATING_MAX);
    expect(purchase!.cost).toBe(PSY_RATING_MAX * 200);

    const maxed = psykerDraft(PSY_RATING_MAX);
    expect(psyAdvanceState(maxed)).toBe('max');
    expect(buyPsyRating(maxed, 'Psy rating')).toBeUndefined();
  });

  it('отрицательный рейтинг не покупается', () => {
    const character = psykerDraft(0);
    character.psy = { ...character.psy, rating: -5 };
    expect(psyAdvanceState(character)).toBe('no-rating');
    expect(buyPsyRating(character, 'Psy rating')).toBeUndefined();
  });
});

describe('дисциплины и силы — свободный текст', () => {
  it('разбор списка через запятую без пустых и повторов', () => {
    expect(parsePsyList(' Telepathy, Divination ,, Telepathy ')).toEqual([
      'Telepathy',
      'Divination',
    ]);
    expect(parsePsyList('')).toEqual([]);
    expect(formatPsyList(['Biomancy', 'Pyromancy'])).toBe(
      'Biomancy, Pyromancy',
    );
  });

  it('история и Excel знают psy.*', () => {
    expect(dh2History.labels?.['psy.rating']).toBe('dh2.psyRating');
    expect(dh2History.labels?.['psy.disciplines']).toBe('dh2.psyDisciplines');
    expect(dh2History.labels?.['psy.powers']).toBe('dh2.psyPowers');

    const character = {
      ...draft(),
      id: 'test-id',
      psy: {
        rating: 2,
        disciplines: ['Telepathy'],
        powers: ['Mind Link'],
      },
    };
    const labels = buildDh2ExcelSections(character, baseConfig, translate)
      .flatMap((section) => section.rows.flatMap((row) => row))
      .filter((cell): cell is string => typeof cell === 'string')
      .map((cell) => cell.trim());
    expect(labels).toContain('dh2.psyRating');
    expect(labels).toContain('dh2.psyDisciplines');
    expect(labels).toContain('dh2.psyPowers');
    expect(labels).toContain('Telepathy');
    expect(labels).toContain('Mind Link');
  });
});

describe('порог теста Фокуса', () => {
  it('Воля с покупками ступеней', () => {
    const character = draft();
    expect(statTotal(character, 'willpower')).toBe(30);
    character.stats = { ...character.stats, willpower: 40 };
    character.statUpgrades = {
      ...character.statUpgrades,
      willpower: [true, true, false, false, false],
    };
    expect(statTotal(character, 'willpower')).toBe(50);
  });
});
