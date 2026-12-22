import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import type {
  PartyChapterRecord,
  PartyLocationRecord,
  PartyRecordV1,
} from '@/lib/parties';
import { parsePortableTable, toPortableTable } from '@/lib/portable-table';

import { removeDir, useTempDataDir } from '@tests/support';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Сцены в переносимом столе 5.2: без `memberId`, с порядком активной сцены,
 * главами/локациями и полным round-trip через парсер.
 */

let dataDir: string;
const NOW = '2026-12-11T00:00:00.000Z';

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

const CHAPTER: PartyChapterRecord = {
  id: 'ch_0000000001',
  name: 'Акт I',
  order: 0,
  createdAt: NOW,
  updatedAt: NOW,
};

const LOCATION: PartyLocationRecord = {
  id: 'loc_0000000001',
  chapterId: CHAPTER.id,
  name: 'Замок',
  order: 0,
  cols: 48,
  rows: 32,
  grid: { unit: 'ft', size: 5 },
  background: 'stone-dark',
  visibleToPlayers: false,
  scenes: [{ sceneId: 'sc_AAAAAAAAAA', x: 2, y: 3 }],
  createdAt: NOW,
  updatedAt: NOW,
};

async function source(
  scenes: ReturnType<typeof makeTestScene>[],
  activeSceneId?: string,
  layout: {
    chapters?: PartyChapterRecord[];
    locations?: PartyLocationRecord[];
  } = {},
) {
  const party = await createPartyWithPlayer({ playerUid: newUid() });
  const withActive: PartyRecordV1 = {
    ...party,
    chapters: layout.chapters ?? [],
    locations: layout.locations ?? [],
    ...(activeSceneId === undefined ? {} : { activeSceneId }),
  };
  return {
    party: withActive,
    ownerUid: withActive.ownerUid,
    notes: [],
    shared: [],
    journal: [],
    scenes,
  };
}

describe('сцены в переносимом столе 5.2', () => {
  it('выгружает сцены без memberId, без folder и сохраняет активную', async () => {
    const scene = makeTestScene({
      id: 'sc_AAAAAAAAAA',
      name: 'Мост',
      visibleToPlayers: true,
      primitives: [
        {
          id: 'sp_0123456789',
          kind: 'polygon',
          role: 'floor',
          opacity: 1,
          points: [
            { x: 0, y: 0 },
            { x: 4, y: 0 },
            { x: 4, y: 3 },
          ],
        },
      ],
      tokens: [
        {
          id: 'tk_0123456789',
          kind: 'pc',
          memberId: 'm_0123456789',
          characterId: 'char-a',
          label: 'Кай',
          x: 2,
          y: 2,
          size: 1,
          visible: true,
          showHp: true,
        },
      ],
    });
    const table = toPortableTable(await source([scene], scene.id));

    expect(table.activeSceneIndex).toBe(0);
    expect(table.scenes?.[0]).toMatchObject({
      name: 'Мост',
      visibleToPlayers: true,
    });
    // Новый экспорт не пишет legacy-папку; структура всегда есть.
    expect(table.scenes?.[0]).not.toHaveProperty('folder');
    expect(table.chapters).toEqual([]);
    expect(table.locations).toEqual([]);
    expect(table.scenes?.[0].tokens[0]).not.toHaveProperty('memberId');
    expect(table.scenes?.[0].tokens[0]).toHaveProperty('characterId', 'char-a');

    const parsed = parsePortableTable(JSON.parse(JSON.stringify(table)));
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.table!.scenes).toHaveLength(1);
    expect(parsed.table!.activeSceneIndex).toBe(0);
    expect(parsed.table).toEqual(table);
  });

  it('сцена главы получает chapterRef, сцена локации — позицию в locations', async () => {
    const inLocation = makeTestScene({
      id: 'sc_AAAAAAAAAA',
      name: 'Зал',
      locationId: LOCATION.id,
    });
    const inChapter = makeTestScene({
      id: 'sc_BBBBBBBBBB',
      name: 'Пролог',
      chapterId: CHAPTER.id,
    });
    const table = toPortableTable(
      await source([inLocation, inChapter], inChapter.id, {
        chapters: [CHAPTER],
        locations: [LOCATION],
      }),
    );

    expect(table.activeSceneIndex).toBe(1);
    expect(table.chapters).toEqual([
      { ref: 'chapter1', name: 'Акт I', order: 0 },
    ]);
    expect(table.locations).toEqual([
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
        scenes: [{ sceneIndex: 0, x: 2, y: 3 }],
      },
    ]);
    expect(table.scenes?.[0]).not.toHaveProperty('chapterRef');
    expect(table.scenes?.[1]).toMatchObject({
      name: 'Пролог',
      chapterRef: 'chapter1',
    });

    const parsed = parsePortableTable(JSON.parse(JSON.stringify(table)));
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.table).toEqual(table);
  });
});
