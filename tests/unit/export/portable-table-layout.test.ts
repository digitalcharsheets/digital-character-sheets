/**
 * Portable 5.2: разбор глав, локаций, расстановки и порталов. `folder` legacy 5.0
 * превращается в главы без потерь; структурированный файл с `folder` даёт
 * warning; битые ссылки, дубли и конфликт родителей отклоняются.
 */

import { describe, expect, it } from 'vitest';

import { parsePortableTable } from '@/lib/portable-table';

import {
  makeLayoutTable as baseTable,
  makeLayoutScene as scene,
} from '@tests/support/portable-layout-fixtures';

describe('parsePortableTable: структура 5.2', () => {
  it('принимает главы, локации и расстановку как есть', () => {
    const parsed = parsePortableTable(baseTable());
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings).toEqual([]);
    if (!parsed.ok) return;
    expect(parsed.table!.chapters).toEqual([
      { ref: 'chapter1', name: 'Акт I', order: 0 },
    ]);
    expect(parsed.table!.locations[0]).toMatchObject({
      ref: 'location1',
      chapterRef: 'chapter1',
      scenes: [{ sceneIndex: 1, x: 2, y: 3 }],
    });
    expect(parsed.table!.scenes![0]).toMatchObject({ chapterRef: 'chapter1' });
    expect(parsed.table!.scenes![1]).not.toHaveProperty('chapterRef');
    expect(parsed.table!.activeSceneIndex).toBe(1);
  });

  it('legacy 5.0: folder превращается в уникальные главы в порядке сцен', () => {
    const parsed = parsePortableTable(
      baseTable({
        chapters: undefined,
        locations: undefined,
        scenes: [
          scene('Раз', { folder: '  Акт I  ' }),
          scene('Два', { folder: 'Акт II' }),
          scene('Три', { folder: 'Акт I' }),
          scene('Четыре', { folder: '   ' }),
          scene('Пять'),
        ],
        activeSceneIndex: 0,
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.table!.chapters).toEqual([
      { ref: 'chapter1', name: 'Акт I', order: 0 },
      { ref: 'chapter2', name: 'Акт II', order: 1 },
    ]);
    expect(parsed.table!.locations).toEqual([]);
    expect(parsed.table!.scenes!.map((item) => item.chapterRef)).toEqual([
      'chapter1',
      'chapter2',
      'chapter1',
      undefined,
      undefined,
    ]);
    expect(JSON.stringify(parsed.table)).not.toContain('folder');
  });

  it('legacy 5.0 без папок даёт пустые chapters и locations', () => {
    const parsed = parsePortableTable(
      baseTable({
        chapters: undefined,
        locations: undefined,
        scenes: [scene('Раз'), scene('Два')],
        activeSceneIndex: 0,
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.table!.chapters).toEqual([]);
    expect(parsed.table!.locations).toEqual([]);
  });

  it('в структурированном файле folder не угадывается, а даёт warning', () => {
    const parsed = parsePortableTable(
      baseTable({
        scenes: [scene('Раз', { folder: 'Старая папка' })],
        locations: [],
        activeSceneIndex: 0,
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.warnings).toEqual([
      { code: 'folder_ignored', params: { scene: 1, folder: 'Старая папка' } },
    ]);
    expect(parsed.table!.chapters).toEqual([
      { ref: 'chapter1', name: 'Акт I', order: 0 },
    ]);
    expect(parsed.table!.scenes![0]).not.toHaveProperty('folder');
    expect(parsed.table!.scenes![0]).not.toHaveProperty('chapterRef');
  });

  it('отвергает битые ссылки, дубли и конфликт родителей', () => {
    const cases: Array<[string, unknown, string]> = [
      [
        'повтор ref главы',
        baseTable({
          chapters: [
            { ref: 'chapter1', name: 'А', order: 0 },
            { ref: 'chapter1', name: 'Б', order: 1 },
          ],
          locations: [],
          scenes: [],
        }),
        'повторяется',
      ],
      [
        'ref локации занят главой',
        baseTable({
          locations: [
            {
              ref: 'chapter1',
              chapterRef: 'chapter1',
              name: 'Замок',
              order: 0,
              cols: 48,
              rows: 32,
              grid: { unit: 'ft', size: 5 },
              background: 'stone-dark',
              visibleToPlayers: false,
              scenes: [],
            },
          ],
          scenes: [],
        }),
        'уже занята',
      ],
      [
        'неизвестная глава у локации',
        baseTable({
          locations: [
            {
              ref: 'location1',
              chapterRef: 'chapter9',
              name: 'Замок',
              order: 0,
              cols: 48,
              rows: 32,
              grid: { unit: 'ft', size: 5 },
              background: 'stone-dark',
              visibleToPlayers: false,
              scenes: [],
            },
          ],
          scenes: [],
        }),
        'неизвестная глава',
      ],
      [
        'неизвестная глава у сцены',
        baseTable({
          chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
          locations: [],
          scenes: [scene('Зал', { chapterRef: 'chapter7' })],
          activeSceneIndex: 0,
        }),
        'неизвестная глава',
      ],
      [
        'sceneIndex вне диапазона',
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
              visibleToPlayers: false,
              scenes: [{ sceneIndex: 5, x: 0, y: 0 }],
            },
          ],
          scenes: [scene('Зал')],
          activeSceneIndex: 0,
        }),
        'вне диапазона',
      ],
      [
        'сцена дважды в одной локации',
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
              visibleToPlayers: false,
              scenes: [
                { sceneIndex: 1, x: 0, y: 0 },
                { sceneIndex: 1, x: 30, y: 0 },
              ],
            },
          ],
          activeSceneIndex: 1,
        }),
        'уже размещена',
      ],
      [
        'сцена в двух локациях',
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
              visibleToPlayers: false,
              scenes: [{ sceneIndex: 1, x: 0, y: 0 }],
            },
            {
              ref: 'location2',
              chapterRef: 'chapter1',
              name: 'Двор',
              order: 1,
              cols: 48,
              rows: 32,
              grid: { unit: 'ft', size: 5 },
              background: 'stone-dark',
              visibleToPlayers: false,
              scenes: [{ sceneIndex: 1, x: 0, y: 0 }],
            },
          ],
          activeSceneIndex: 1,
        }),
        'уже размещена',
      ],
      [
        'сцена одновременно в главе и локации',
        baseTable({
          scenes: [scene('Зал', { chapterRef: 'chapter1' })],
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
              visibleToPlayers: false,
              scenes: [{ sceneIndex: 0, x: 0, y: 0 }],
            },
          ],
          activeSceneIndex: 0,
        }),
        'одновременно в главе и в локации',
      ],
      [
        'legacy chapterRef без chapters',
        baseTable({
          chapters: undefined,
          locations: undefined,
          scenes: [scene('Зал', { chapterRef: 'chapter1' })],
          activeSceneIndex: 0,
        }),
        'только вместе с chapters',
      ],
    ];
    for (const [label, table, expected] of cases) {
      const parsed = parsePortableTable(table);
      expect(parsed.ok, label).toBe(false);
      expect(parsed.errors.join(' '), label).toContain(expected);
    }
  });
});
