import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import type {
  PartyChapterRecord,
  PartyLocationRecord,
  PartyRecordV1,
} from '@/lib/parties';
import {
  parsePortableTable,
  PortableTableExportError,
  toPortableTable,
} from '@/lib/portable-table';
import type { ScenePortal, SceneRecord } from '@/lib/scene';

import { removeDir, useTempDataDir } from '@tests/support';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Порталы в переносимом столе 5.2: `PortableScene.portals` хранит цель
 * индексом `scenes`, без `po_`/`sc_`; экспорт битого портала — fail-closed
 * (`broken_portal`), разбор 5.2 проверяет границы, «не сама сцена» и «та же
 * локация». Импорт порталов — в `tests/unit/api/import-portals.test.ts`.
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

const LOCATION_A: PartyLocationRecord = {
  id: 'loc_0000000001',
  chapterId: CHAPTER.id,
  name: 'Зал',
  order: 0,
  cols: 48,
  rows: 32,
  grid: { unit: 'ft', size: 5 },
  background: 'stone-dark',
  visibleToPlayers: false,
  scenes: [
    { sceneId: 'sc_AAAAAAAAAA', x: 0, y: 0 },
    { sceneId: 'sc_BBBBBBBBBB', x: 24, y: 0 },
  ],
  createdAt: NOW,
  updatedAt: NOW,
};

const LOCATION_B: PartyLocationRecord = {
  ...LOCATION_A,
  id: 'loc_0000000002',
  name: 'Подвал',
  order: 1,
  scenes: [{ sceneId: 'sc_BBBBBBBBBB', x: 0, y: 0 }],
};

function portal(overrides: Partial<ScenePortal> = {}): ScenePortal {
  return {
    id: 'po_0000000001',
    targetSceneId: 'sc_BBBBBBBBBB',
    x: 2,
    y: 2,
    label: 'Выход',
    ...overrides,
  };
}

async function source(
  scenes: SceneRecord[],
  layout: {
    chapters?: PartyChapterRecord[];
    locations?: PartyLocationRecord[];
  } = {},
) {
  const party = await createPartyWithPlayer({ playerUid: newUid() });
  const withLayout: PartyRecordV1 = {
    ...party,
    chapters: layout.chapters ?? [],
    locations: layout.locations ?? [],
  };
  return {
    party: withLayout,
    ownerUid: withLayout.ownerUid,
    notes: [],
    shared: [],
    journal: [],
    scenes,
  };
}

function locatedScenes(
  options: { secondLocation?: boolean } = {},
): SceneRecord[] {
  const a = makeTestScene({
    id: 'sc_AAAAAAAAAA',
    name: 'Вход',
    locationId: LOCATION_A.id,
    portals: [portal()],
  });
  const b = makeTestScene({
    id: 'sc_BBBBBBBBBB',
    name: 'Выход',
    locationId: options.secondLocation ? LOCATION_B.id : LOCATION_A.id,
  });
  return [a, b];
}

async function expectExportError(
  input: ReturnType<typeof source>,
): Promise<PortableTableExportError> {
  const resolved = await input;
  try {
    toPortableTable(resolved);
  } catch (error) {
    if (error instanceof PortableTableExportError) return error;
    throw error;
  }
  throw new Error('expected PortableTableExportError');
}

describe('экспорт порталов 5.2', () => {
  it('переводит цель в индекс сцены и не пишет po_/sc_', async () => {
    const table = toPortableTable(
      await source(locatedScenes(), {
        chapters: [CHAPTER],
        locations: [LOCATION_A],
      }),
    );
    expect(table.scenes?.[0].portals).toEqual([
      { targetSceneIndex: 1, x: 2, y: 2, label: 'Выход' },
    ]);
    expect(table.scenes?.[1]).not.toHaveProperty('portals');

    const json = JSON.stringify(table);
    expect(json).not.toMatch(/"po_[0-9A-HJKMNP-TV-Z]{10}"/);
    expect(json).not.toContain('sc_AAAAAAAAAA');
    expect(json).not.toContain('sc_BBBBBBBBBB');
    expect(json).toContain('"targetSceneIndex":1');

    const parsed = parsePortableTable(JSON.parse(json));
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.table).toEqual(table);
  });

  it('битая цель (неизвестная/другая локация/сама сцена) — broken_portal', async () => {
    const unknown = locatedScenes();
    unknown[0].portals = [portal({ targetSceneId: 'sc_0000000009' })];
    const unknownError = await expectExportError(
      source(unknown, { chapters: [CHAPTER], locations: [LOCATION_A] }),
    );
    expect(unknownError.code).toBe('broken_portal');
    expect(unknownError.detail).toContain('portal_target_unknown');

    const otherLocation = await expectExportError(
      source(locatedScenes({ secondLocation: true }), {
        chapters: [CHAPTER],
        locations: [
          { ...LOCATION_A, scenes: [{ sceneId: 'sc_AAAAAAAAAA', x: 0, y: 0 }] },
          LOCATION_B,
        ],
      }),
    );
    expect(otherLocation.code).toBe('broken_portal');
    expect(otherLocation.detail).toContain('portal_target_mismatch');

    const self = locatedScenes();
    self[0].portals = [portal({ targetSceneId: 'sc_AAAAAAAAAA' })];
    const selfError = await expectExportError(
      source(self, { chapters: [CHAPTER], locations: [LOCATION_A] }),
    );
    expect(selfError.code).toBe('broken_portal');
    expect(selfError.detail).toContain('portal_target_self');
  });
});

function sceneFixture(
  name: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    name,
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: 'off',
    primitives: [],
    tokens: [],
    visibleToPlayers: false,
    ...overrides,
  };
}

function locationFixture(
  ref: string,
  name: string,
  order: number,
  scenes: Array<{ sceneIndex: number; x: number; y: number }>,
): Record<string, unknown> {
  return {
    ref,
    chapterRef: 'chapter1',
    name,
    order,
    cols: 48,
    rows: 32,
    grid: { unit: 'ft', size: 5 },
    background: 'stone-dark',
    visibleToPlayers: false,
    scenes,
  };
}

function rawTable(
  overrides: {
    scenes?: unknown[];
    locations?: unknown[];
    chapters?: unknown[];
  } = {},
): Record<string, unknown> {
  return {
    name: 'Стол',
    description: '',
    systemId: 'test-system',
    grants: [],
    chapters: overrides.chapters ?? [
      { ref: 'chapter1', name: 'Акт I', order: 0 },
    ],
    locations: overrides.locations ?? [
      locationFixture('location1', 'Зал', 0, [
        { sceneIndex: 0, x: 0, y: 0 },
        { sceneIndex: 1, x: 24, y: 0 },
      ]),
    ],
    scenes: overrides.scenes ?? [
      sceneFixture('Вход', {
        portals: [{ targetSceneIndex: 1, x: 2, y: 2, label: 'Выход' }],
      }),
      sceneFixture('Выход'),
    ],
  };
}

function scenesOf(
  table: Record<string, unknown>,
): Array<Record<string, unknown>> {
  return table.scenes as Array<Record<string, unknown>>;
}

describe('разбор порталов 5.2', () => {
  it('принимает валидные порталы и отбрасывает лишние поля', () => {
    const table = rawTable({
      scenes: [
        sceneFixture('Вход', {
          portals: [
            { targetSceneIndex: 1, x: 2, y: 2.5, label: '  Выход  ' },
            { targetSceneIndex: 1, x: 0, y: 0, extra: 'drop' },
          ],
        }),
        sceneFixture('Выход'),
      ],
    });
    const parsed = parsePortableTable(table);
    expect(parsed.ok).toBe(true);
    expect(parsed.table?.scenes?.[0].portals).toEqual([
      { targetSceneIndex: 1, x: 2, y: 2.5, label: 'Выход' },
      { targetSceneIndex: 1, x: 0, y: 0 },
    ]);
    expect(parsed.table?.scenes?.[0].portals?.[1]).not.toHaveProperty('extra');
  });

  it.each([
    {
      name: 'цель вне диапазона',
      portals: [{ targetSceneIndex: 5, x: 1, y: 1 }],
      expected: 'вне диапазона',
    },
    {
      name: 'цель — сама сцена',
      portals: [{ targetSceneIndex: 0, x: 1, y: 1 }],
      expected: 'цель не может быть самой сценой',
    },
    {
      name: 'отрицательный индекс',
      portals: [{ targetSceneIndex: -1, x: 1, y: 1 }],
      expected: 'неотрицательный индекс',
    },
    {
      name: 'x не по шагу 0.5',
      portals: [{ targetSceneIndex: 1, x: 1.3, y: 1 }],
      expected: 'шагом 0.5',
    },
    {
      name: 'пустая подпись',
      portals: [{ targetSceneIndex: 1, x: 1, y: 1, label: '   ' }],
      expected: 'пустое значение',
    },
    {
      name: 'длинная подпись',
      portals: [{ targetSceneIndex: 1, x: 1, y: 1, label: 'x'.repeat(81) }],
      expected: 'длиннее 80',
    },
    {
      name: 'порталы не массив',
      portals: 'oops',
      expected: 'portals: ожидался массив',
    },
  ])('отклоняет: $name', ({ portals, expected }) => {
    const table = rawTable();
    scenesOf(table)[0].portals = portals;
    const parsed = parsePortableTable(table);
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.join(' ')).toContain(expected);
  });

  it('больше 20 порталов — ошибка', () => {
    const table = rawTable();
    scenesOf(table)[0].portals = Array.from({ length: 21 }, () => ({
      targetSceneIndex: 1,
      x: 1,
      y: 1,
    }));
    const parsed = parsePortableTable(table);
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.join(' ')).toContain('больше 20 переходов');
  });

  it('порталы у сцены не из локации — ошибка', () => {
    const table = rawTable({
      scenes: [
        sceneFixture('Пролог', {
          chapterRef: 'chapter1',
          portals: [{ targetSceneIndex: 1, x: 1, y: 1 }],
        }),
        sceneFixture('Выход'),
      ],
      locations: [
        locationFixture('location1', 'Зал', 0, [{ sceneIndex: 1, x: 0, y: 0 }]),
      ],
    });
    const parsed = parsePortableTable(table);
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.join(' ')).toContain(
      'переходы допустимы только у сцены в локации',
    );
  });

  it('цель в другой локации — ошибка', () => {
    const table = rawTable({
      locations: [
        locationFixture('location1', 'Зал', 0, [{ sceneIndex: 0, x: 0, y: 0 }]),
        locationFixture('location2', 'Подвал', 1, [
          { sceneIndex: 1, x: 0, y: 0 },
        ]),
      ],
    });
    const parsed = parsePortableTable(table);
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.join(' ')).toContain(
      'цель должна быть сценой той же локации',
    );
  });
});
