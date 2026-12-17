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
 * Версии файла сцены в рантайме: читается и пишется только текущая схема.
 * Файлы других версий получают карантин и не открываются; конвертация сцен
 * прежних версий — задача скрипта обновления данных, а не сервера.
 *
 * Проверяем через публичный `getPartyScene` с файлом на диске:
 * `normalizeSceneRecord` остаётся внутренней деталью.
 */

const NOW = '2026-12-10T00:00:00.000Z';
const SCENE_ID = 'sc_0123456789';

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

function writeSceneFile(value: unknown): void {
  const file = scenePath(party.id, SCENE_ID);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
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

  it('сцену v5 с плоской геометрией читает и мягко поднимает до v6', async () => {
    writeSceneFile(sceneFile(5, [FLAT_FLOOR]));
    const scene = (await readScene()) as Record<string, unknown>;
    const primitives = scene.primitives as Array<Record<string, unknown>>;

    expect(scene.v).toBe(6);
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
    expect(scene).toMatchObject({ v: 6, locationId: 'loc_0123456789' });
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

  it('более новую схему (v7) не переписывает и не карантинит', async () => {
    const value = sceneFile(7, []);
    const raw = JSON.stringify(value);
    writeSceneFile(value);

    expect(await readScene()).toEqual({ status: 404 });
    // Файл остался на месте и не тронут: чужую версию не перезаписываем.
    expect(fs.readFileSync(scenePath(party.id, SCENE_ID), 'utf8')).toBe(raw);
    expect(quarantinedSceneIds()).toEqual([]);
  });
});
