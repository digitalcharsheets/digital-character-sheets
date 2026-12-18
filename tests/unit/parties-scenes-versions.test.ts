import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { getPartyScene, PartySceneError } from '@/lib/parties';
import { getQuarantineDir } from '@/lib/storage';

import { installLayoutTest } from '@tests/support/layout-service';
import { scenePath } from '@tests/support/party-scenes';

/**
 * Версии файла сцены на диске глазами сервиса: `v8` без `texture` читается
 * лениво как `v9 + off` с сохранением matrix/мира, `v8` с `texture` и `v9`
 * без `texture` — ошибка чтения с карантином, `v9` — no-op без перезаписи.
 * Строгий разбор и цепочки апгрейда — в `tests/unit/scene/scene-v9-*`.
 */

const t = installLayoutTest();

const NOW = '2026-12-10T00:00:00.000Z';
const SCENE_ID = 'sc_0123456789';
const ROTATE_90 = [0, 1, -1, 0, 12.5, -1.5];
// Сдвиг на клетку: не identity, поэтому остаётся в записи и проверяется мир.
const SHIFT = [1, 0, 0, 1, 1, 1];

const FLAT_FLOOR = {
  id: 'sp_0123456789',
  kind: 'polygon',
  role: 'floor',
  opacity: 1,
  points: [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 3 },
    { x: 0, y: 3 },
  ],
};

/** Мировые фигуры v8: повёрнутый rect и сдвинутый rect у края холста 24×16. */
const V8_PRIMITIVES = [
  {
    id: 'sp_0000000001',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 4,
    y: 4,
    w: 6,
    h: 3,
    matrix: ROTATE_90,
  },
  {
    id: 'sp_0000000002',
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    x: 19,
    y: 11,
    w: 4,
    h: 4,
    matrix: SHIFT,
  },
];

function sceneFile(
  version: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    v: version,
    id: SCENE_ID,
    name: 'Сцена',
    rev: 1,
    createdAt: NOW,
    updatedAt: NOW,
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    primitives: [],
    tokens: [],
    ...overrides,
  };
}

/** Сырой файл сцены мимо сервиса: проверяем чтение/карантин как с диска. */
function writeRawFile(value: unknown): string {
  const file = scenePath(t.party.id, SCENE_ID);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = JSON.stringify(value);
  fs.writeFileSync(file, raw);
  return raw;
}

async function readRawScene(): Promise<unknown> {
  try {
    return await getPartyScene(t.party, t.gmUid, SCENE_ID);
  } catch (error) {
    if (error instanceof PartySceneError) return { status: error.status };
    throw error;
  }
}

function sceneQuarantined(): boolean {
  const dir = getQuarantineDir('parties');
  if (!fs.existsSync(dir)) return false;
  return fs
    .readdirSync(dir)
    .some((name) => name.startsWith(`${t.party.id}-${SCENE_ID}`));
}

describe('сцена: версии v8/v9 на диске', () => {
  it('v8 без texture читается лениво как v9+off, matrix/мир сохраняются, файл не переписывается', async () => {
    const raw = writeRawFile(
      sceneFile(8, { primitives: V8_PRIMITIVES, rev: 3 }),
    );
    const scene = (await readRawScene()) as Record<string, unknown>;
    const primitives = scene.primitives as Array<Record<string, unknown>>;

    expect(scene).toMatchObject({
      v: 9,
      id: SCENE_ID,
      texture: 'off',
      rev: 3,
      background: 'stone-dark',
    });
    expect(primitives).toHaveLength(2);
    expect(primitives[0]).toMatchObject({
      kind: 'rect',
      x: 4,
      y: 4,
      w: 6,
      h: 3,
      matrix: ROTATE_90,
    });
    expect(primitives[1]).toMatchObject({
      kind: 'rect',
      x: 19,
      y: 11,
      w: 4,
      h: 4,
      matrix: SHIFT,
    });
    // Ленивое чтение не переписывает v8 на диске: это делает data:upgrade.
    expect(fs.readFileSync(scenePath(t.party.id, SCENE_ID), 'utf8')).toBe(raw);
  });

  it('v8 с texture не поднимается: 404 и карантин вместо тихой потери выбора', async () => {
    writeRawFile(sceneFile(8, { texture: 'soft' }));

    expect(await readRawScene()).toEqual({ status: 404 });
    expect(sceneQuarantined()).toBe(true);
    // Карантин — копия: файл остаётся на месте для разбора.
    expect(fs.existsSync(scenePath(t.party.id, SCENE_ID))).toBe(true);
  });

  for (const texture of ['off', 'soft', 'strong'] as const) {
    it(`v9 с texture=${texture} читается как есть и не переписывается (no-op)`, async () => {
      const value = sceneFile(9, {
        texture,
        primitives: V8_PRIMITIVES,
        rev: 4,
      });
      const raw = writeRawFile(value);
      const scene = (await readRawScene()) as Record<string, unknown>;
      const primitives = scene.primitives as Array<Record<string, unknown>>;

      expect(scene).toMatchObject({
        v: 9,
        id: SCENE_ID,
        texture,
        rev: 4,
      });
      expect(primitives.map((item) => item.matrix)).toEqual([ROTATE_90, SHIFT]);
      expect(fs.readFileSync(scenePath(t.party.id, SCENE_ID), 'utf8')).toBe(
        raw,
      );
    });
  }

  it('v9 без texture — невалидная запись: 404 и карантин', async () => {
    writeRawFile(sceneFile(9, { primitives: [FLAT_FLOOR] }));

    expect(await readRawScene()).toEqual({ status: 404 });
    expect(sceneQuarantined()).toBe(true);
  });
});
