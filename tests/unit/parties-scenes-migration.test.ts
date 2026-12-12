import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { PartyRecordV1 } from '@/lib/parties/record';
import { getPartyScene, PartySceneError } from '@/lib/parties/scenes';

import { removeDir, useTempDataDir } from '@tests/support';
import { newSceneParty, scenePath } from '@tests/support/party-scenes';

/**
 * Миграция сцены схемы v1 (0.40.0) в v2 (0.41.0). Старый `type` был и
 * геометрией, и ролью; мигрированный примитив обязан быть плоским, как его
 * ждёт нормализатор, иначе существующие сцены уходят в карантин.
 *
 * Проверяем через публичный `getPartyScene` с файлом на диске: `normalizeSceneRecord`
 * остаётся внутренней деталью и не должен появляться в тестах (гейт
 * dead-code считал бы это новым test-only символом).
 */

const NOW = '2026-12-10T00:00:00.000Z';
const SCENE_ID = 'sc_0123456789';

const SQUARE = [
  { x: 0, y: 0 },
  { x: 4, y: 0 },
  { x: 4, y: 3 },
  { x: 0, y: 3 },
];

function v1Scene(
  primitives: unknown[],
  overrides: Record<string, unknown> = {},
) {
  return {
    v: 1,
    id: SCENE_ID,
    name: 'Старая сцена',
    rev: 3,
    createdAt: NOW,
    updatedAt: NOW,
    grid: { cols: 24, rows: 16, unit: 'm', size: 1 },
    background: 'stone-dark',
    primitives,
    tokens: [],
    ...overrides,
  };
}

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

/** Положить сырой файл сцены так, как его оставила версия 0.40.0. */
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

describe('миграция сцены v1 → v2', () => {
  it('читает v1-фигуру как плоский примитив схемы v2', async () => {
    writeSceneFile(
      v1Scene([{ id: 'sp_0123456789', type: 'floor', points: SQUARE }]),
    );
    const scene = (await readScene()) as Record<string, unknown>;

    expect(scene).toMatchObject({ v: 2, id: SCENE_ID });
    const primitives = scene.primitives as Array<Record<string, unknown>>;
    expect(primitives).toHaveLength(1);
    expect(primitives[0]).toMatchObject({
      id: 'sp_0123456789',
      kind: 'polygon',
      role: 'floor',
    });
    expect(primitives[0]).toHaveProperty('points', SQUARE);
  });

  it('wall и door становятся ломаными — как их рисовал рендерер v1', async () => {
    writeSceneFile(
      v1Scene([
        { id: 'sp_AAAAAAAAAA', type: 'wall', points: SQUARE },
        { id: 'sp_BBBBBBBBBB', type: 'door', points: SQUARE },
      ]),
    );
    const scene = (await readScene()) as Record<string, unknown>;
    const primitives = scene.primitives as Array<Record<string, unknown>>;

    expect(primitives.map((primitive) => primitive.kind)).toEqual([
      'polyline',
      'polyline',
    ]);
    expect(primitives.map((primitive) => primitive.role)).toEqual([
      'wall',
      'door',
    ]);
  });

  it('метка v1 остаётся меткой', async () => {
    writeSceneFile(
      v1Scene([
        {
          id: 'sp_0123456789',
          type: 'label',
          x: 2,
          y: 2,
          text: 'Мост',
          opacity: 1,
        },
      ]),
    );
    const scene = (await readScene()) as Record<string, unknown>;
    const primitives = scene.primitives as Array<Record<string, unknown>>;

    expect(primitives[0]).toMatchObject({
      kind: 'label',
      x: 2,
      y: 2,
      text: 'Мост',
    });
  });

  it('неизвестный v1-тип не теряется молча — сцена уходит в карантин', async () => {
    writeSceneFile(
      v1Scene([{ id: 'sp_0123456789', type: 'stair', points: SQUARE }]),
    );
    expect(await readScene()).toEqual({ status: 404 });
  });

  it('более новая схема не переписывается и не карантинится', async () => {
    writeSceneFile(
      v1Scene([{ id: 'sp_0123456789', type: 'floor', points: SQUARE }], {
        v: 3,
      }),
    );
    expect(await readScene()).toEqual({ status: 404 });
    // Файл остался на месте: чужую версию не трогаем.
    expect(fs.existsSync(scenePath(party.id, SCENE_ID))).toBe(true);
  });

  it('v2-сцена с плоской геометрией читается без изменений', async () => {
    writeSceneFile({
      v: 2,
      id: SCENE_ID,
      name: 'Новая',
      rev: 1,
      createdAt: NOW,
      updatedAt: NOW,
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      background: 'paper',
      primitives: [
        {
          id: 'sp_0123456789',
          kind: 'polygon',
          role: 'water',
          opacity: 1,
          points: SQUARE,
        },
      ],
      tokens: [],
    });
    const scene = (await readScene()) as Record<string, unknown>;
    const primitives = scene.primitives as Array<Record<string, unknown>>;

    expect(scene.v).toBe(2);
    expect(primitives[0]).toMatchObject({ kind: 'polygon', role: 'water' });
  });
});
