import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  getPartyScene,
  PartySceneError,
  type PartyRecordV1,
} from '@/lib/parties';
import { getQuarantineDir } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';
import { newSceneParty, scenePath } from '@tests/support/party-scenes';

/**
 * Версии файла сцены в рантайме: читается и пишется только текущая схема v11.
 * Файлы v5–v10 лениво поднимаются при чтении (v6-`path` переводится в
 * контуры, v7/v8 получают `texture: 'off'` без новых геометрических полей,
 * v9 — тождественно, v10 — тождественно с группами токенов; `token.groupId`
 * в v5–v9 и `width` у rect/ellipse/polygon/замкнутой arc в v5–v10
 * запрещены) и не переписываются; v1–v4 конвертирует только `data:upgrade`,
 * поэтому они получают карантин. Более новая схема не трогается и не
 * карантинится.
 *
 * Проверяем через публичный `getPartyScene` с файлом на диске:
 * `normalizeSceneRecord` остаётся внутренней деталью.
 */

const NOW = '2026-12-10T00:00:00.000Z';
const SCENE_ID = 'sc_0123456789';
const GROUP_ID = 'grp_0123456789';

const SQUARE = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 4, y: 3 },
  { x: 0, y: 3 },
];

function sceneFile(
  version: number,
  primitives: unknown[] = [],
  overrides: Record<string, unknown> = {},
) {
  return {
    v: version,
    id: SCENE_ID,
    name: 'Сцена',
    rev: 1,
    createdAt: NOW,
    updatedAt: NOW,
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    primitives,
    tokens: [],
    ...overrides,
  };
}

const FLAT_FLOOR = {
  id: 'sp_0123456789',
  kind: 'polygon',
  role: 'floor',
  opacity: 1,
  points: SQUARE,
};

/** Открытый v6-`path`: три опорные точки и толщина, которые дают два `C`. */
const V6_OPEN_PATH = {
  id: 'sp_ABCDEFGHJK',
  kind: 'path',
  role: 'wall',
  opacity: 1,
  closed: false,
  width: 0.24,
  points: [
    { x: 2, y: 2 },
    { x: 4, y: 2 },
    { x: 6, y: 4 },
  ],
  label: 'Тропа',
  groupId: GROUP_ID,
};

/** Замкнутый v6-`path`: три опорные точки дают три `C`, последний — в старт. */
const V6_CLOSED_PATH = {
  id: 'sp_0000000001',
  kind: 'path',
  role: 'floor',
  opacity: 1,
  closed: true,
  points: [
    { x: 1, y: 1 },
    { x: 5, y: 1 },
    { x: 5, y: 5 },
  ],
};

let dataDir: string;
let gmUid: string;
let party: PartyRecordV1;

beforeEach(async () => {
  dataDir = useTempDataDir();
  ({ gmUid, party } = await newSceneParty());
});

afterEach(() => {
  removeDir(dataDir);
});

function writeSceneFile(value: unknown): string {
  const file = scenePath(party.id, SCENE_ID);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = JSON.stringify(value);
  fs.writeFileSync(file, raw);
  return raw;
}

/** Чтение через сервис: `SceneRecord` или HTTP-статус ошибки. */
async function readScene(): Promise<unknown> {
  try {
    return await getPartyScene(party, gmUid, SCENE_ID);
  } catch (error) {
    if (error instanceof PartySceneError) return { status: error.status };
    throw error;
  }
}

function quarantinedSceneIds(): string[] {
  const dir = getQuarantineDir('parties');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir);
}

/** Сцена этой партии лежит в карантине: копия сделана, оригинал на месте. */
function expectSceneQuarantined(): void {
  expect(
    quarantinedSceneIds().some((name) =>
      name.startsWith(`${party.id}-${SCENE_ID}`),
    ),
  ).toBe(true);
}

describe('версии сцены в рантайме', () => {
  it('сцену v1 с прежними типами примитивов не читает и отправляет в карантин', async () => {
    writeSceneFile(
      sceneFile(1, [{ id: 'sp_0123456789', type: 'floor', points: SQUARE }]),
    );

    expect(await readScene()).toEqual({ status: 404 });
    expectSceneQuarantined();
    // Карантин — копия: сам файл остаётся на месте для разбора оператором.
    expect(fs.existsSync(scenePath(party.id, SCENE_ID))).toBe(true);
  });

  it('сцену v2 с плоской геометрией не читает и отправляет в карантин', async () => {
    writeSceneFile(sceneFile(2, [FLAT_FLOOR]));

    expect(await readScene()).toEqual({ status: 404 });
    expectSceneQuarantined();
  });

  it('сцену v3 с плоской геометрией не читает и отправляет в карантин', async () => {
    writeSceneFile(sceneFile(3, [FLAT_FLOOR]));

    expect(await readScene()).toEqual({ status: 404 });
    expectSceneQuarantined();
  });

  it('сцену v4 (0.52) не читает и отправляет в карантин: порталы требуют v5', async () => {
    writeSceneFile(sceneFile(4, [FLAT_FLOOR]));

    expect(await readScene()).toEqual({ status: 404 });
    expectSceneQuarantined();
  });

  it('сцену v5 с плоской геометрией читает и мягко поднимает до v11', async () => {
    writeSceneFile(sceneFile(5, [FLAT_FLOOR]));
    const scene = (await readScene()) as Record<string, unknown>;
    const primitives = scene.primitives as Array<Record<string, unknown>>;

    expect(scene).toMatchObject({ v: 11, texture: 'off' });
    expect(primitives[0]).toMatchObject({
      id: 'sp_0123456789',
      kind: 'polygon',
      role: 'floor',
    });
    expect(primitives[0]).toHaveProperty('points', SQUARE);
    expect(scene.portals).toBeUndefined();
  });

  it('сцену v5 с валидным порталом в локации читает вместе с порталами', async () => {
    const target = sceneFile(5, [FLAT_FLOOR], {
      id: 'sc_9876543210',
      locationId: 'loc_0123456789',
      name: 'Цель',
    });
    const source = sceneFile(5, [FLAT_FLOOR], {
      locationId: 'loc_0123456789',
      portals: [
        {
          id: 'po_0123456789',
          targetSceneId: 'sc_9876543210',
          x: 2,
          y: 2,
          label: 'Выход',
        },
      ],
    });
    fs.mkdirSync(path.dirname(scenePath(party.id, 'sc_9876543210')), {
      recursive: true,
    });
    fs.writeFileSync(
      scenePath(party.id, 'sc_9876543210'),
      JSON.stringify(target),
    );
    writeSceneFile(source);

    const scene = (await readScene()) as Record<string, unknown>;
    expect(scene).toMatchObject({
      v: 11,
      texture: 'off',
      locationId: 'loc_0123456789',
    });
    expect(scene.portals).toEqual([
      {
        id: 'po_0123456789',
        targetSceneId: 'sc_9876543210',
        x: 2,
        y: 2,
        label: 'Выход',
      },
    ]);
  });

  it('прежний тип примитива не принимается даже в файле v5', async () => {
    writeSceneFile(
      sceneFile(5, [{ id: 'sp_0123456789', type: 'floor', points: SQUARE }]),
    );

    expect(await readScene()).toEqual({ status: 404 });
    expectSceneQuarantined();
  });

  it('сцену v6 с path читает и переводит контур в C-сегменты без перезаписи файла', async () => {
    const raw = writeSceneFile(
      sceneFile(6, [FLAT_FLOOR, V6_OPEN_PATH, V6_CLOSED_PATH]),
    );
    const scene = (await readScene()) as Record<string, unknown>;
    const primitives = scene.primitives as Array<Record<string, unknown>>;

    expect(scene).toMatchObject({ v: 11, texture: 'off' });
    expect(primitives[0]).toMatchObject({ kind: 'polygon' });

    const open = primitives[1];
    expect(open).toMatchObject({
      id: 'sp_ABCDEFGHJK',
      kind: 'path',
      role: 'wall',
      opacity: 1,
      fillRule: 'evenodd',
      width: 0.24,
      label: 'Тропа',
      groupId: GROUP_ID,
    });
    expect(open).not.toHaveProperty('points');
    expect(open).not.toHaveProperty('closed');
    const openContours = open.contours as Array<Record<string, unknown>>;
    expect(openContours).toHaveLength(1);
    expect(openContours[0]).toMatchObject({
      closed: false,
      start: { x: 2, y: 2 },
    });
    const openSegments = openContours[0].segments as Array<
      Record<string, unknown>
    >;
    expect(openSegments.map((segment) => segment.type)).toEqual(['C', 'C']);
    expect(openSegments[1]).toMatchObject({ x: 6, y: 4 });

    const closed = primitives[2];
    expect(closed).toMatchObject({
      id: 'sp_0000000001',
      kind: 'path',
      role: 'floor',
      fillRule: 'evenodd',
    });
    expect(closed).not.toHaveProperty('width');
    const closedContours = closed.contours as Array<Record<string, unknown>>;
    expect(closedContours).toHaveLength(1);
    expect(closedContours[0]).toMatchObject({
      closed: true,
      start: { x: 1, y: 1 },
    });
    const closedSegments = closedContours[0].segments as Array<
      Record<string, unknown>
    >;
    expect(closedSegments.map((segment) => segment.type)).toEqual([
      'C',
      'C',
      'C',
    ]);
    expect(closedSegments[2]).toMatchObject({ x: 1, y: 1 });

    // Ленивое чтение не переписывает файл: он остаётся v6 до data:upgrade.
    expect(fs.readFileSync(scenePath(party.id, SCENE_ID), 'utf8')).toBe(raw);
  });

  it('v6-сцену с path v7-формы (contours) не читает и отправляет в карантин', async () => {
    writeSceneFile(
      sceneFile(6, [
        {
          id: 'sp_0123456789',
          kind: 'path',
          role: 'wall',
          opacity: 1,
          fillRule: 'evenodd',
          contours: [
            {
              closed: false,
              start: { x: 1, y: 1 },
              segments: [{ type: 'L', x: 3, y: 3 }],
            },
          ],
        },
      ]),
    );

    expect(await readScene()).toEqual({ status: 404 });
    expectSceneQuarantined();
  });

  it('сцену v7 читает лениво до v11 и не переписывает', async () => {
    const value = sceneFile(7, [FLAT_FLOOR]);
    const raw = writeSceneFile(value);
    const scene = (await readScene()) as Record<string, unknown>;

    expect(scene).toMatchObject({ v: 11, id: SCENE_ID, texture: 'off' });
    // Ленивый подъём не добавляет matrix и не трогает файл на диске.
    expect(scene.primitives).toEqual([FLAT_FLOOR]);
    expect(fs.readFileSync(scenePath(party.id, SCENE_ID), 'utf8')).toBe(raw);
  });

  it('сцену v8 читает лениво до v11 с texture off и не переписывает', async () => {
    const value = sceneFile(8, [FLAT_FLOOR]);
    const raw = writeSceneFile(value);
    const scene = (await readScene()) as Record<string, unknown>;

    expect(scene).toMatchObject({ v: 11, id: SCENE_ID, texture: 'off' });
    expect(scene.primitives).toEqual([FLAT_FLOOR]);
    expect(fs.readFileSync(scenePath(party.id, SCENE_ID), 'utf8')).toBe(raw);
  });

  it('более новую схему (v12) не переписывает и не карантинит', async () => {
    const value = sceneFile(12, []);
    const raw = writeSceneFile(value);

    expect(await readScene()).toEqual({ status: 404 });
    // Файл остался на месте и не тронут: чужую версию не перезаписываем.
    expect(fs.readFileSync(scenePath(party.id, SCENE_ID), 'utf8')).toBe(raw);
    expect(quarantinedSceneIds()).toEqual([]);
  });
});
