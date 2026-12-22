/**
 * Portable 5.2: экспорт глав, локаций, расстановки и порталов. Чистый `toPortableTable`
 * сортирует главы/локации по `order`, присваивает стабильные refs и fail
 * closed, если раскладка повреждена (висячая ссылка, чужая сетка).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import type {
  PartyChapterRecord,
  PartyLocationRecord,
  PartyRecordV1,
} from '@/lib/parties';
import {
  PortableTableExportError,
  toPortableTable,
} from '@/lib/portable-table';

import { removeDir, useTempDataDir } from '@tests/support';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

let dataDir: string;
const NOW = '2026-12-11T00:00:00.000Z';

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

async function exportSource(
  partyPatch: Partial<PartyRecordV1>,
  scenes: ReturnType<typeof makeTestScene>[],
) {
  const party = await createPartyWithPlayer({ playerUid: newUid() });
  return {
    party: { ...party, ...partyPatch },
    ownerUid: party.ownerUid,
    notes: [],
    shared: [],
    journal: [],
    scenes,
  };
}

describe('toPortableTable: главы, локации и fail closed', () => {
  it('сортирует главы/локации по order и присваивает стабильные refs', async () => {
    const chapters: PartyChapterRecord[] = [
      {
        id: 'ch_0000000002',
        name: 'Акт II',
        order: 5,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'ch_0000000001',
        name: 'Акт I',
        order: 0,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    const locations: PartyLocationRecord[] = [
      {
        id: 'loc_0000000002',
        chapterId: 'ch_0000000002',
        name: 'Лес',
        order: 7,
        cols: 72,
        rows: 48,
        grid: { unit: 'm', size: 2 },
        background: 'paper',
        visibleToPlayers: false,
        scenes: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'loc_0000000001',
        chapterId: 'ch_0000000001',
        name: 'Замок',
        order: 1,
        cols: 48,
        rows: 32,
        grid: { unit: 'ft', size: 5 },
        background: 'stone-dark',
        visibleToPlayers: false,
        scenes: [{ sceneId: 'sc_AAAAAAAAAA', x: 1, y: 2 }],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    const scenes = [
      makeTestScene({
        id: 'sc_AAAAAAAAAA',
        name: 'Зал',
        locationId: 'loc_0000000001',
      }),
      makeTestScene({
        id: 'sc_BBBBBBBBBB',
        name: 'Пролог',
        chapterId: 'ch_0000000002',
      }),
    ];
    const table = toPortableTable(
      await exportSource(
        {
          activeSceneId: 'sc_AAAAAAAAAA',
          chapters,
          locations,
        },
        scenes,
      ),
    );

    expect(table.chapters).toEqual([
      { ref: 'chapter1', name: 'Акт I', order: 0 },
      { ref: 'chapter2', name: 'Акт II', order: 5 },
    ]);
    expect(table.locations.map((location) => location.ref)).toEqual([
      'location1',
      'location2',
    ]);
    expect(table.locations[0]).toMatchObject({
      chapterRef: 'chapter1',
      cols: 48,
      rows: 32,
      scenes: [{ sceneIndex: 0, x: 1, y: 2 }],
    });
    expect(table.locations[1]).toMatchObject({
      chapterRef: 'chapter2',
      cols: 72,
      rows: 48,
      scenes: [],
      grid: { unit: 'm', size: 2 },
      background: 'paper',
    });
    expect(table.scenes![0].chapterRef).toBeUndefined();
    expect(table.scenes![1].chapterRef).toBe('chapter2');
    expect(table.activeSceneIndex).toBe(0);
  });

  it('не экспортирует повреждённую раскладку', async () => {
    const chapters: PartyChapterRecord[] = [
      {
        id: 'ch_0000000001',
        name: 'Акт I',
        order: 0,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    const locations: PartyLocationRecord[] = [
      {
        id: 'loc_0000000001',
        chapterId: 'ch_0000000001',
        name: 'Замок',
        order: 0,
        cols: 48,
        rows: 32,
        grid: { unit: 'ft', size: 5 },
        background: 'stone-dark',
        visibleToPlayers: false,
        scenes: [{ sceneId: 'sc_AAAAAAAAAA', x: 0, y: 0 }],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    // Сцена объявляет локацию, но её нет в расстановке — висячая ссылка.
    const broken = await exportSource(
      { chapters, locations: [{ ...locations[0], scenes: [] }] },
      [makeTestScene({ id: 'sc_AAAAAAAAAA', locationId: 'loc_0000000001' })],
    );
    expect(() => toPortableTable(broken)).toThrow(PortableTableExportError);
    try {
      toPortableTable(broken);
    } catch (error) {
      expect((error as PortableTableExportError).code).toBe('broken_layout');
    }

    // Чужая сетка: сцена не совпадает с общей сеткой локации.
    const mismatched = await exportSource({ chapters, locations }, [
      makeTestScene({
        id: 'sc_AAAAAAAAAA',
        locationId: 'loc_0000000001',
        grid: { cols: 24, rows: 16, unit: 'm', size: 1 },
      }),
    ]);
    expect(() => toPortableTable(mismatched)).toThrow(/grid_mismatch/);

    // Сцена выходит за холст локации: экспорт fail closed, код понятен.
    const outside = await exportSource(
      {
        chapters,
        locations: [
          {
            ...locations[0],
            cols: 8,
            rows: 8,
            scenes: [{ sceneId: 'sc_AAAAAAAAAA', x: 0, y: 0 }],
          },
        ],
      },
      [
        makeTestScene({
          id: 'sc_AAAAAAAAAA',
          locationId: 'loc_0000000001',
        }),
      ],
    );
    expect(() => toPortableTable(outside)).toThrow(/scene_out_of_canvas/);
  });
});
