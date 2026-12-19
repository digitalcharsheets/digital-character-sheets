import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { getPartyScene, PartySceneError } from '@/lib/parties';
import { getQuarantineDir } from '@/lib/storage';

import { installLayoutTest } from '@tests/support/layout-service';
import { scenePath } from '@tests/support/party-scenes';

/**
 * Версии файла сцены на диске глазами сервиса: `v8` без `texture` читается
 * лениво как `v11 + off`, `v9` с `texture` — как `v11`, `v10` — как `v11`
 * без перезаписи; `v8`/`v9` с `token.groupId`, `v9` без `texture` и `v10` с
 * `width` у rect/ellipse/polygon/замкнутой arc — ошибка чтения с карантином;
 * `v11` (включая группы и `width` всех фигур) — no-op без перезаписи.
 * Строгий разбор и цепочки апгрейда — в `tests/unit/scene/scene-v11-*`.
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

const tokenA = {
  id: 'tk_0000000001',
  kind: 'npc',
  label: 'А',
  x: 1,
  y: 1,
  size: 1,
  visible: true,
  showHp: false,
};
const tokenB = {
  ...tokenA,
  id: 'tk_0000000002',
  x: 3,
  label: 'Б',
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

describe('сцена: версии v8/v9/v10/v11 на диске', () => {
  it('v8 без texture читается лениво как v11+off, matrix/мир сохраняются, файл не переписывается', async () => {
    const raw = writeRawFile(
      sceneFile(8, { primitives: V8_PRIMITIVES, rev: 3 }),
    );
    const scene = (await readRawScene()) as Record<string, unknown>;
    const primitives = scene.primitives as Array<Record<string, unknown>>;

    expect(scene).toMatchObject({
      v: 11,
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

  const GROUP = 'grp_0000000001';
  const TOKEN_GROUP = 'grp_0000000009';

  for (const texture of ['off', 'soft', 'strong'] as const) {
    it(`v9 с texture=${texture} читается лениво как v11 и не переписывается`, async () => {
      const value = sceneFile(9, {
        texture,
        primitives: V8_PRIMITIVES,
        rev: 4,
      });
      const raw = writeRawFile(value);
      const scene = (await readRawScene()) as Record<string, unknown>;
      const primitives = scene.primitives as Array<Record<string, unknown>>;

      expect(scene).toMatchObject({
        v: 11,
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

  it('v9 без texture и v9 с token.groupId — невалидная запись: 404 и карантин', async () => {
    writeRawFile(sceneFile(9, { primitives: [FLAT_FLOOR] }));
    expect(await readRawScene()).toEqual({ status: 404 });
    expect(sceneQuarantined()).toBe(true);

    writeRawFile(
      sceneFile(9, {
        texture: 'off',
        tokens: [
          { ...tokenA, groupId: TOKEN_GROUP },
          { ...tokenB, groupId: TOKEN_GROUP },
        ],
      }),
    );
    expect(await readRawScene()).toEqual({ status: 404 });
  });

  it('v10 с texture, примитивной и токен-группой читается как v11 и не переписывается', async () => {
    const value = sceneFile(10, {
      texture: 'soft',
      primitives: [
        { ...V8_PRIMITIVES[0], groupId: GROUP },
        { ...V8_PRIMITIVES[1], groupId: GROUP },
      ],
      tokens: [
        { ...tokenA, groupId: TOKEN_GROUP },
        { ...tokenB, groupId: TOKEN_GROUP },
      ],
      rev: 5,
    });
    const raw = writeRawFile(value);
    const scene = (await readRawScene()) as Record<string, unknown>;
    expect(scene).toMatchObject({
      v: 11,
      id: SCENE_ID,
      texture: 'soft',
      rev: 5,
    });
    const tokens = scene.tokens as Array<Record<string, unknown>>;
    expect(tokens.map((token) => token.groupId)).toEqual([
      TOKEN_GROUP,
      TOKEN_GROUP,
    ]);
    expect(
      (scene.primitives as Array<Record<string, unknown>>).map(
        (item) => item.groupId,
      ),
    ).toEqual([GROUP, GROUP]);
    expect(fs.readFileSync(scenePath(t.party.id, SCENE_ID), 'utf8')).toBe(raw);
  });

  it('v10/v11 со смешением groupId у примитива и токена — 404 и карантин', async () => {
    writeRawFile(
      sceneFile(10, {
        texture: 'off',
        primitives: [
          { ...V8_PRIMITIVES[0], groupId: GROUP },
          { ...V8_PRIMITIVES[1], groupId: GROUP },
        ],
        tokens: [
          { ...tokenA, groupId: GROUP },
          { ...tokenB, groupId: GROUP },
        ],
      }),
    );
    expect(await readRawScene()).toEqual({ status: 404 });
  });

  it('v11 с width у rect/ellipse/polygon/замкнутой arc читается как есть и не переписывается', async () => {
    const value = sceneFile(11, {
      texture: 'off',
      primitives: [
        { ...FLAT_FLOOR, kind: 'rect', x: 1, y: 1, w: 4, h: 3, width: 0.5 },
        {
          id: 'sp_0000000002',
          kind: 'ellipse',
          role: 'wall',
          opacity: 1,
          cx: 10,
          cy: 8,
          rx: 1,
          ry: 1,
          width: 0.75,
        },
        {
          id: 'sp_0000000003',
          kind: 'arc',
          role: 'wall',
          opacity: 1,
          cx: 16,
          cy: 8,
          rx: 0.5,
          ry: 0.5,
          start: 180,
          end: 360,
          closed: true,
          width: 1.5,
        },
      ],
    });
    const raw = writeRawFile(value);
    const scene = (await readRawScene()) as Record<string, unknown>;
    expect(scene).toMatchObject({ v: 11, texture: 'off' });
    expect(
      (scene.primitives as Array<Record<string, unknown>>).map(
        (item) => item.width,
      ),
    ).toEqual([0.5, 0.75, 1.5]);
    expect(fs.readFileSync(scenePath(t.party.id, SCENE_ID), 'utf8')).toBe(raw);
  });

  it('v10 с width у rect/замкнутой arc — 404 и карантин: в v10 его не было', async () => {
    writeRawFile(
      sceneFile(10, {
        texture: 'off',
        primitives: [
          { ...FLAT_FLOOR, kind: 'rect', x: 1, y: 1, w: 4, h: 3, width: 0.5 },
        ],
      }),
    );
    expect(await readRawScene()).toEqual({ status: 404 });
    expect(sceneQuarantined()).toBe(true);
  });
});
