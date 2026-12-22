import { describe, expect, it } from 'vitest';

import { dh2BulkEditor } from '@/games/dh2/bulk-editor';
import { PSY_RATING_MAX } from '@/games/dh2/psy';
import type { BulkEditorTable } from '@/games/types';
import { translations } from '@/lib/i18n/translations';

/**
 * ─── LANDMARK: DH2 BULK EDITOR ────────────────────────────────────────────
 * Таблицы массового редактора 2-й редакции: десять характеристик вместе с
 * influence, пси-рейтинг в жизненных показателях. Хост проверяет только
 * общий контракт слота; здесь — значения и патчи самой редакции.
 */

function tableOf(tableId: string): BulkEditorTable<any> {
  const table = dh2BulkEditor.find((item) => item.id === tableId);
  if (!table) throw new Error(`нет таблицы ${tableId} у dh2`);
  return table;
}

function valuesOf(table: BulkEditorTable<any>, character: unknown) {
  const values: Record<string, number | string> = {};
  for (const column of table.columns) {
    values[column.key] = column.value(character as never);
  }
  return values;
}

describe('таблицы характеристик', () => {
  it('dh2: десять колонок с influence', () => {
    const table = tableOf('dh2-stats');
    expect(table.columns).toHaveLength(10);
    expect(table.columns.map((column) => column.key)).toContain('influence');
    const values = valuesOf(table, {
      id: 'x',
      name: 'X',
      stats: { influence: 45 },
    });
    expect(values.influence).toBe(45);
  });

  it('dh2: патч пишет influence', () => {
    const table = tableOf('dh2-stats');
    const patch = table.apply({ stats: {} } as never, {
      influence: 45,
    }) as { stats: Record<string, number> };
    expect(patch.stats.influence).toBe(45);
  });
});

describe('таблицы жизненных показателей', () => {
  it('dh2: psy rating в колонках и патче, элитные/аптитюды — не bulk', () => {
    const table = tableOf('dh2-vitals');
    expect(table.columns.map((column) => column.key)).toContain('psyRating');
    expect(
      table.columns.find((column) => column.key === 'psyRating')?.max,
    ).toBe(PSY_RATING_MAX);
    const character = {
      wounds: { current: 5, max: 12, notes: '' },
      fatePoints: { current: 1, max: 3, notes: '' },
      insanityPoints: { total: 2, notes: '' },
      corruptionPoints: { total: 0, notes: '' },
      psy: { rating: 2, disciplines: ['Telepathy'], powers: [] },
      experience: 500,
    };
    const values = valuesOf(table, character);
    expect(values.psyRating).toBe(2);
    const patch = table.apply(character as never, {
      woundsMax: 20,
      fateMax: 5,
      insanity: 1,
      corruption: 0,
      psyRating: 3,
      experience: 900,
    }) as Record<string, any>;
    expect(patch.psy).toEqual({
      rating: 3,
      disciplines: ['Telepathy'],
      powers: [],
    });
    expect(patch.wounds.max).toBe(20);
    expect(patch.experience).toBe(900);

    // Потолок рейтинга 10 держит и массовый редактор.
    const clamped = table.apply(character as never, {
      woundsMax: 12,
      fateMax: 3,
      insanity: 2,
      corruption: 0,
      psyRating: 14,
      experience: 500,
    }) as Record<string, any>;
    expect(clamped.psy.rating).toBe(PSY_RATING_MAX);
  });

  it('dh2: таблицы и вкладки редакции', () => {
    expect(dh2BulkEditor.map((table) => table.id)).toEqual([
      'dh2-stats',
      'dh2-vitals',
    ]);
    expect(dh2BulkEditor.map((table) => table.tab.id)).toEqual([
      'stats',
      'dh-vitals',
    ]);
    expect(dh2BulkEditor.map((table) => table.tab.order)).toEqual([10, 20]);
  });

  it('dh2: заголовок vitals называет редакцию (en/ru)', () => {
    // Вкладку `dh-vitals` делят DH1 и DH2: без редакции в заголовке две
    // карточки «Dark Heresy Vitals» неразличимы (UI-44).
    const stats = tableOf('dh2-stats');
    const vitals = tableOf('dh2-vitals');
    expect(vitals.editionNameKey).toBe('games.dh2.name');
    expect(stats.editionNameKey).toBe('games.dh2.name');

    const composed = (language: 'en' | 'ru') =>
      `${translations[language][vitals.titleKey]} · ${translations[language][vitals.editionNameKey!]}`;
    expect(composed('en')).toBe('Dark Heresy Vitals · 2nd Edition');
    expect(composed('ru')).toBe('Статы Dark Heresy · 2-я редакция');
  });
});
