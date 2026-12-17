/**
 * Portable 5.2: форма полей глав/локаций/расстановки/порталов и лимиты 50/30/200/20.
 */

import { describe, expect, it } from 'vitest';

import { parsePortableTable } from '@/lib/portable-table';

import {
  makeLayoutTable as baseTable,
  makeLayoutScene as scene,
} from '@tests/support/portable-layout-fixtures';

describe('parsePortableTable: форма и лимиты 5.2', () => {
  it('проверяет форму полей, имена, порядок и сетку', () => {
    const cases: Array<[string, unknown, string]> = [
      [
        'ref с пробелом',
        baseTable({ chapters: [{ ref: 'bad ref', name: 'А', order: 0 }] }),
        'идентификатор вида',
      ],
      [
        'имя главы длиннее 80',
        baseTable({
          chapters: [{ ref: 'chapter1', name: 'x'.repeat(81), order: 0 }],
        }),
        'длиннее 80',
      ],
      [
        'отрицательный order',
        baseTable({
          chapters: [{ ref: 'chapter1', name: 'А', order: -1 }],
        }),
        'меньше 0',
      ],
      [
        'дробный order локации',
        baseTable({
          locations: [
            {
              ref: 'location1',
              chapterRef: 'chapter1',
              name: 'Замок',
              order: 1.5,
              cols: 48,
              rows: 32,
              grid: { unit: 'ft', size: 5 },
              background: 'stone-dark',
              scenes: [],
            },
          ],
        }),
        'целое число',
      ],
      [
        'неизвестная единица сетки',
        baseTable({
          locations: [
            {
              ref: 'location1',
              chapterRef: 'chapter1',
              name: 'Замок',
              order: 0,
              cols: 48,
              rows: 32,
              grid: { unit: 'km', size: 5 },
              background: 'stone-dark',
              scenes: [],
            },
          ],
        }),
        'ft | m',
      ],
      [
        'размер клетки вне лимита',
        baseTable({
          locations: [
            {
              ref: 'location1',
              chapterRef: 'chapter1',
              name: 'Замок',
              order: 0,
              cols: 48,
              rows: 32,
              grid: { unit: 'm', size: 101 },
              background: 'stone-dark',
              scenes: [],
            },
          ],
        }),
        'больше 100',
      ],
      [
        'неизвестный фон',
        baseTable({
          locations: [
            {
              ref: 'location1',
              chapterRef: 'chapter1',
              name: 'Замок',
              order: 0,
              cols: 48,
              rows: 32,
              grid: { unit: 'ft', size: 5 },
              background: 'neon',
              scenes: [],
            },
          ],
        }),
        'stone-dark | paper | none',
      ],
      [
        'отрицательная позиция',
        baseTable({
          locations: [
            {
              ref: 'location1',
              chapterRef: 'chapter1',
              name: 'Замок',
              order: 0,
              cols: 48,
              rows: 32,
              grid: { unit: 'ft', size: 5 },
              background: 'stone-dark',
              scenes: [{ sceneIndex: 1, x: -1, y: 0 }],
            },
          ],
        }),
        'меньше 0',
      ],
      [
        'дробная позиция',
        baseTable({
          locations: [
            {
              ref: 'location1',
              chapterRef: 'chapter1',
              name: 'Замок',
              order: 0,
              cols: 48,
              rows: 32,
              grid: { unit: 'ft', size: 5 },
              background: 'stone-dark',
              scenes: [{ sceneIndex: 1, x: 0, y: 0.5 }],
            },
          ],
        }),
        'целое число',
      ],
      [
        'нет массива scenes у локации',
        baseTable({
          locations: [
            {
              ref: 'location1',
              chapterRef: 'chapter1',
              name: 'Замок',
              order: 0,
              cols: 48,
              rows: 32,
              grid: { unit: 'ft', size: 5 },
              background: 'stone-dark',
            },
          ],
        }),
        'scenes: ожидался массив',
      ],
      [
        'activeSceneIndex вне диапазона',
        baseTable({ activeSceneIndex: 2 }),
        'activeSceneIndex: сцена #3 вне диапазона',
      ],
      [
        'отрицательный activeSceneIndex',
        baseTable({ activeSceneIndex: -1 }),
        'ожидался индекс сцены',
      ],
    ];
    for (const [label, table, expected] of cases) {
      const parsed = parsePortableTable(table);
      expect(parsed.ok, label).toBe(false);
      expect(parsed.errors.join(' '), label).toContain(expected);
    }
  });

  it('держит лимиты 50/30/200/20', () => {
    const manyChapters = Array.from({ length: 51 }, (_, index) => ({
      ref: `chapter${index + 1}`,
      name: `Глава ${index + 1}`,
      order: index,
    }));
    const chapters = parsePortableTable(
      baseTable({ chapters: manyChapters, locations: [], scenes: [] }),
    );
    expect(chapters.ok).toBe(false);
    expect(chapters.errors.join(' ')).toContain('больше 50 глав');

    const manyLocations = Array.from({ length: 31 }, (_, index) => ({
      ref: `location${index + 1}`,
      chapterRef: 'chapter1',
      name: `Локация ${index + 1}`,
      order: index,
      cols: 48,
      rows: 32,
      grid: { unit: 'ft', size: 5 },
      background: 'stone-dark',
      scenes: [],
    }));
    const locations = parsePortableTable(
      baseTable({ locations: manyLocations, scenes: [] }),
    );
    expect(locations.ok).toBe(false);
    expect(locations.errors.join(' ')).toContain('больше 30 локаций');

    const crowded = parsePortableTable(
      baseTable({
        locations: [
          {
            ref: 'location1',
            chapterRef: 'chapter1',
            name: 'Замок',
            order: 0,
            cols: 48,
            rows: 32,
            grid: { unit: 'ft', size: 5 },
            background: 'stone-dark',
            scenes: Array.from({ length: 21 }, (_, index) => ({
              sceneIndex: index,
              x: 0,
              y: 0,
            })),
          },
        ],
        scenes: Array.from({ length: 21 }, (_, index) =>
          scene(`Сцена ${index + 1}`),
        ),
        activeSceneIndex: 0,
      }),
    );
    expect(crowded.ok).toBe(false);
    expect(crowded.errors.join(' ')).toContain('больше 20 сцен');

    const manyScenes = parsePortableTable(
      baseTable({
        chapters: [],
        locations: [],
        scenes: Array.from({ length: 201 }, (_, index) =>
          scene(`Сцена ${index + 1}`),
        ),
      }),
    );
    expect(manyScenes.ok).toBe(false);
    expect(manyScenes.errors.join(' ')).toContain('больше 200 штук');
  });
});
