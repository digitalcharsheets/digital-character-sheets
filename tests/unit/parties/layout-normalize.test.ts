import { describe, expect, it } from 'vitest';

import { normalizeChapter, normalizeLocation } from '@/lib/parties/layout';
import { SCENE_LIMITS } from '@/lib/scene';

import { chapter, location } from '@tests/support/layout-fixtures';

const CH1 = 'ch_AAAAAAAAAA';
const CH2 = 'ch_BBBBBBBBBB';
const LOC1 = 'loc_AAAAAAAAAA';
const LOC2 = 'loc_BBBBBBBBBB';
const SC1 = 'sc_AAAAAAAAAA';
const T2 = '2026-12-16T10:00:00.000Z';

function id(index: number): string {
  return `sc_${String(index).padStart(10, '0')}`;
}

describe('normalizeChapter', () => {
  it('собирает запись по allowlist и нормализует дату', () => {
    const normalized = normalizeChapter({
      ...chapter(),
      name: '  Глава 1  ',
      createdAt: '2026-12-16T12:00:00+03:00',
      extra: 'лишнее',
    });
    expect(normalized).toEqual({ ...chapter(), name: 'Глава 1' });
    expect(
      normalizeChapter({
        ...chapter(),
        name: 'x'.repeat(SCENE_LIMITS.chapterNameChars),
      }),
    ).not.toBeNull();
  });

  it('отклоняет битую запись', () => {
    const bad: unknown[] = [
      null,
      [],
      'x',
      { ...chapter(), id: 'ch_bad' },
      { ...chapter(), id: LOC1 },
      { ...chapter(), name: '' },
      { ...chapter(), name: '   ' },
      { ...chapter(), name: 'x'.repeat(SCENE_LIMITS.chapterNameChars + 1) },
      { ...chapter(), order: -1 },
      { ...chapter(), order: 1.5 },
      { ...chapter(), order: '0' },
      { ...chapter(), createdAt: 'вчера' },
      { ...chapter(), updatedAt: '' },
    ];
    for (const raw of bad) expect(normalizeChapter(raw)).toBeNull();
  });
});

describe('normalizeLocation', () => {
  it('собирает локацию по allowlist и нормализует вложенные поля', () => {
    const raw = {
      ...location(),
      name: '  Зал  ',
      order: 2,
      grid: { unit: 'm', size: 2, extra: 'лишнее' },
      background: 'paper',
      scenes: [{ sceneId: SC1, x: 4, y: 8, extra: 'лишнее' }],
      extra: 'лишнее',
    };
    expect(normalizeLocation(raw)).toEqual({
      ...location(),
      name: 'Зал',
      order: 2,
      grid: { unit: 'm', size: 2 },
      background: 'paper',
      scenes: [{ sceneId: SC1, x: 4, y: 8 }],
    });
    expect(
      normalizeLocation({
        ...location(),
        name: 'x'.repeat(SCENE_LIMITS.locationNameChars),
        updatedAt: T2,
      }),
    ).not.toBeNull();
  });

  it('отклоняет битую локацию', () => {
    const valid = location({ scenes: [{ sceneId: SC1, x: 4, y: 8 }] });
    const bad: unknown[] = [
      null,
      [],
      'x',
      { ...valid, id: 'loc_bad' },
      { ...valid, id: CH1 },
      { ...valid, chapterId: LOC2 },
      { ...valid, name: '' },
      { ...valid, name: '   ' },
      { ...valid, name: 'x'.repeat(SCENE_LIMITS.locationNameChars + 1) },
      { ...valid, order: -1 },
      { ...valid, order: 2.5 },
      { ...valid, cols: undefined },
      { ...valid, rows: undefined },
      { ...valid, cols: 7 },
      { ...valid, cols: 481 },
      { ...valid, rows: 8.5 },
      { ...valid, cols: '48' },
      { ...valid, grid: { unit: 'km', size: 5 } },
      { ...valid, grid: { unit: 'ft', size: 0 } },
      { ...valid, grid: { unit: 'ft', size: 101 } },
      { ...valid, grid: { unit: 'ft', size: 2.5 } },
      { ...valid, background: 'void' },
      { ...valid, scenes: undefined },
      { ...valid, scenes: {} },
      { ...valid, scenes: ['sc_AAAAAAAAAA'] },
      { ...valid, scenes: [{ sceneId: 'sc_bad', x: 0, y: 0 }] },
      { ...valid, scenes: [{ sceneId: SC1, x: -1, y: 0 }] },
      { ...valid, scenes: [{ sceneId: SC1, x: 0, y: 1.5 }] },
      { ...valid, createdAt: 'вчера' },
      { ...valid, updatedAt: '' },
    ];
    for (const raw of bad) expect(normalizeLocation(raw)).toBeNull();
  });

  it('не проверяет лимит 20 сцен и кросс-ссылки — это работа валидатора', () => {
    const placements = Array.from({ length: 21 }, (_, i) => ({
      sceneId: id(i),
      x: i * 4,
      y: 0,
    }));
    // Главы CH2 нет, сцен SC1… в наборе тоже: нормализатор смотрит только форму.
    const normalized = normalizeLocation(
      location({ chapterId: CH2, scenes: placements }),
    );
    expect(normalized?.scenes).toEqual(placements);
  });
});
