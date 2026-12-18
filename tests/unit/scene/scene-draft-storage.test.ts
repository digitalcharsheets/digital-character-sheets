import { describe, expect, it } from 'vitest';

import {
  clearSceneDraft,
  saveSceneDraft,
  takeSceneDraft,
} from '@/components/scene/scene-draft-storage';
import { restoreSceneDraft } from '@/components/scene/scene-draft-upgrade';
import {
  SCENE_SCHEMA_VERSION,
  type ScenePathPrimitive,
  type SceneRecord,
} from '@/lib/scene';

import {
  cubic,
  line,
  openContour,
  pt,
  testArc,
  testPath,
  testToken,
  v6Path,
} from '@tests/support/curve-validation-shapes';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Черновик сцены в sessionStorage: тонкое сырое хранилище и восстановление
 * через upgrade-цепочку. Ключ, TTL и удаление при чтении — контракт; версию,
 * legacy-геометрию и применимость к серверной ревизии решает
 * `scene-draft-upgrade.ts`.
 */

const PARTY = 'p_AAAAAAAAAA';
const BASE = makeTestScene();
const KEY = `dcs:scene-draft:${PARTY}:${BASE.id}`;

/** Подмена sessionStorage: тесты не зависят от браузерного окружения. */
function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

/** Сырой черновик версии `version` на базе валидной текущей сцены. */
function draftV(
  version: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const { v: _v, texture: _texture, ...base } = BASE;
  return {
    ...base,
    v: version,
    ...(version === SCENE_SCHEMA_VERSION ? { texture: 'off' } : {}),
    ...overrides,
  };
}

/** Положить черновик под ключ сцены `BASE.id` (как это делает saveSceneDraft). */
function storeDraft(storage: ReturnType<typeof memoryStorage>, draft: unknown) {
  storage.setItem(KEY, JSON.stringify(draft));
}

function restore(
  storage: ReturnType<typeof memoryStorage>,
  draft: unknown,
  record: SceneRecord = BASE,
) {
  storeDraft(storage, draft);
  return restoreSceneDraft(PARTY, BASE.id, record, storage);
}

const LEGACY_RECT = {
  id: 'sp_0000000001',
  kind: 'rect',
  role: 'floor',
  opacity: 1,
  x: 1.3,
  y: 1,
  w: 2,
  h: 2,
};

const MATRIX_RECT = {
  ...LEGACY_RECT,
  x: 4,
  y: 4,
  w: 6,
  h: 3,
  matrix: [1, 0, 0, 1, 0.5, 0.5],
};

describe('черновик сцены в sessionStorage', () => {
  it('сохраняет черновик под ключом сцены; take отдаёт сырой JSON и удаляет запись', () => {
    const storage = memoryStorage();
    const scene = makeTestScene({ name: 'Гнездо' });

    saveSceneDraft(PARTY, scene, storage);
    expect([...storage.values.keys()]).toEqual([KEY]);
    expect(takeSceneDraft(PARTY, scene.id, storage)).toMatchObject({
      status: 'ok',
      draft: { name: 'Гнездо', v: SCENE_SCHEMA_VERSION },
    });
    expect(storage.values.size).toBe(0);
    expect(takeSceneDraft(PARTY, scene.id, storage)).toEqual({
      status: 'empty',
    });
  });

  it('не путает сцены одного стола', () => {
    const storage = memoryStorage();
    const first = makeTestScene({ id: 'sc_AAAAAAAAAA', name: 'Первая' });
    const second = makeTestScene({ id: 'sc_BBBBBBBBBB', name: 'Вторая' });

    saveSceneDraft(PARTY, first, storage);
    saveSceneDraft(PARTY, second, storage);

    expect(takeSceneDraft(PARTY, 'sc_AAAAAAAAAA', storage)).toMatchObject({
      status: 'ok',
      draft: { name: 'Первая' },
    });
    expect(takeSceneDraft(PARTY, 'sc_BBBBBBBBBB', storage)).toMatchObject({
      status: 'ok',
      draft: { name: 'Вторая' },
    });
  });

  it('удаляет черновик по clearSceneDraft', () => {
    const storage = memoryStorage();
    const scene = makeTestScene();
    saveSceneDraft(PARTY, scene, storage);
    clearSceneDraft(PARTY, scene.id, storage);
    expect(storage.values.size).toBe(0);
  });

  it('битый JSON: take → corrupt и удаляет запись', () => {
    const storage = memoryStorage();
    storage.setItem(KEY, '{не json');

    expect(takeSceneDraft(PARTY, BASE.id, storage)).toEqual({
      status: 'corrupt',
    });
    expect(storage.values.size).toBe(0);
    expect(takeSceneDraft(PARTY, BASE.id, storage)).toEqual({
      status: 'empty',
    });
  });

  it('сырой API не валидирует и не приводит тип', () => {
    const storage = memoryStorage();
    for (const raw of ['null', '42', '"строка"', '[1,2]', '{"v":"x"}']) {
      storage.setItem(KEY, raw);
      expect(takeSceneDraft(PARTY, BASE.id, storage)).toEqual({
        status: 'ok',
        draft: JSON.parse(raw),
      });
      expect(storage.values.size).toBe(0);
    }
  });

  it('без хранилища молчит, а не падает', () => {
    const scene = makeTestScene();
    expect(() => saveSceneDraft(PARTY, scene, null)).not.toThrow();
    expect(takeSceneDraft(PARTY, scene.id, null)).toEqual({ status: 'empty' });
    expect(() => clearSceneDraft(PARTY, scene.id, null)).not.toThrow();
  });

  it('ошибки storage не выходят наружу: getItem → empty, set/remove глотаются', () => {
    const blocked = {
      getItem: (): string | null => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(() => saveSceneDraft(PARTY, makeTestScene(), blocked)).not.toThrow();
    expect(takeSceneDraft(PARTY, BASE.id, blocked)).toEqual({
      status: 'empty',
    });
    expect(() => clearSceneDraft(PARTY, BASE.id, blocked)).not.toThrow();

    // removeItem упал, но чтение удалось: черновик не теряем.
    const storage = memoryStorage();
    storage.setItem(KEY, JSON.stringify(draftV(9, { name: 'Draft' })));
    const noRemove = {
      ...storage,
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(takeSceneDraft(PARTY, BASE.id, noRemove)).toMatchObject({
      status: 'ok',
      draft: { name: 'Draft' },
    });
  });
});

describe('restoreSceneDraft: upgrade и применимость', () => {
  it('v9: применяются правки, черновик расходуется', () => {
    const storage = memoryStorage();
    const outcome = restore(
      storage,
      draftV(9, { name: 'Draft v9', texture: 'soft', rev: 1 }),
    );
    if (outcome.status !== 'restored') throw new Error('expected restored');
    expect(outcome.upgradedFrom).toBeNull();
    expect(outcome.scene).toMatchObject({
      v: 9,
      texture: 'soft',
      name: 'Draft v9',
      rev: 1,
    });
    expect(storage.values.size).toBe(0);
  });

  it.each([5, 6, 7, 8])('v%i → v9: upgradedFrom и texture off', (version) => {
    const storage = memoryStorage();
    const outcome = restore(
      storage,
      draftV(version, { name: `Draft v${version}` }),
    );
    if (outcome.status !== 'restored') throw new Error('expected restored');
    expect(outcome).toMatchObject({ upgradedFrom: version });
    expect(outcome.scene).toMatchObject({
      v: 9,
      texture: 'off',
      name: `Draft v${version}`,
    });
    expect(storage.values.size).toBe(0);
  });

  it('v6: path конвертируется в контуры, v8: matrix сохраняется', () => {
    const storage = memoryStorage();
    const v6 = restore(
      storage,
      draftV(6, { primitives: [v6Path({ width: 0.5 })] }),
    );
    if (v6.status !== 'restored') throw new Error('expected restored');
    const path = v6.scene.primitives[0] as ScenePathPrimitive;
    expect(path.contours[0].segments).toHaveLength(2);
    expect(v6.scene.primitives[0]).not.toHaveProperty('points');

    const v8 = restore(
      storage,
      draftV(8, { primitives: [MATRIX_RECT], tokens: [testToken()] }),
    );
    if (v8.status !== 'restored') throw new Error('expected restored');
    expect(v8.scene.primitives[0].matrix).toEqual([1, 0, 0, 1, 0.5, 0.5]);
  });

  it('legacy-геометрия не снапится: off-grid arc/path и rect', () => {
    const storage = memoryStorage();
    const arc = testArc({
      cx: 8.5,
      cy: 8.25,
      rx: 3.1,
      ry: 2.9,
      start: 10.5,
      end: 200.25,
    });
    const path = testPath({
      contours: [
        openContour(
          [line(4.37, 2.63), cubic(5.14, 1.27, 6.83, 1.91, 7.29, 2.44)],
          pt(1.23, 1.47),
        ),
      ],
    });
    const outcome = restore(
      storage,
      draftV(7, { primitives: [arc, path, LEGACY_RECT] }),
    );
    if (outcome.status !== 'restored') throw new Error('expected restored');
    expect(outcome.scene.primitives[0]).toMatchObject({
      kind: 'arc',
      cx: 8.5,
      cy: 8.25,
      rx: 3.1,
      ry: 2.9,
    });
    const migrated = outcome.scene.primitives[1] as ScenePathPrimitive;
    expect(migrated.contours[0].start).toEqual(pt(1.23, 1.47));
    expect(migrated.contours[0].segments[0]).toEqual(line(4.37, 2.63));
    expect(migrated.contours[0].segments[1]).toEqual(
      cubic(5.14, 1.27, 6.83, 1.91, 7.29, 2.44),
    );
    expect(outcome.scene.primitives[2]).toMatchObject({ kind: 'rect', x: 1.3 });
  });

  it('id/rev/updatedAt берутся у серверной сцены', () => {
    const storage = memoryStorage();
    const record = {
      ...BASE,
      rev: 1,
      updatedAt: '2026-12-16T10:00:00.000Z',
    };
    const outcome = restore(
      storage,
      draftV(8, { name: 'Draft', updatedAt: '2026-12-10T00:00:00.000Z' }),
      record,
    );
    if (outcome.status !== 'restored') throw new Error('expected restored');
    expect(outcome.scene).toMatchObject({
      id: BASE.id,
      rev: 1,
      updatedAt: record.updatedAt,
      name: 'Draft',
    });
  });

  it.each([
    ['rev mismatch', draftV(9, { rev: 2 })],
    ['rev mismatch в v7', draftV(7, { rev: 9 })],
  ])('%s → outdated и сброс', (_name, draft) => {
    const storage = memoryStorage();
    expect(restore(storage, draft)).toEqual({ status: 'outdated' });
    expect(storage.values.size).toBe(0);
  });

  it('id mismatch → outdated: черновик чужой сцены не применяется', () => {
    const storage = memoryStorage();
    const outcome = restore(
      storage,
      draftV(9, { id: 'sc_BBBBBBBBBB', rev: 1 }),
    );
    expect(outcome).toEqual({ status: 'outdated' });
    expect(storage.values.size).toBe(0);
  });

  it.each([
    ['битый JSON', '{не json'],
    [
      'нет v',
      (() => {
        const { v: _v, ...rest } = draftV(9);
        return rest;
      })(),
    ],
    ['v строкой', draftV(9, { v: '9' })],
    ['v9 с чужим texture', draftV(9, { texture: 'neon' })],
    [
      'v9 без texture',
      (() => {
        const { texture: _t, ...rest } = draftV(9);
        return rest;
      })(),
    ],
    [
      'v7 с matrix',
      draftV(7, { primitives: [{ ...testArc(), matrix: [1, 0, 0, 1, 0, 0] }] }),
    ],
    ['v8 с texture', draftV(8, { texture: 'soft' })],
    ['v6 с texture', draftV(6, { texture: 'off' })],
  ])('%s → corrupt и сброс', (_name, draft) => {
    const storage = memoryStorage();
    expect(restore(storage, draft)).toEqual({ status: 'corrupt' });
    expect(storage.values.size).toBe(0);
  });

  it('v4 → unsupported, v10 → future; запись сброшена', () => {
    const storage = memoryStorage();
    expect(restore(storage, draftV(4))).toEqual({ status: 'unsupported' });
    expect(storage.values.size).toBe(0);
    expect(restore(storage, draftV(10))).toEqual({ status: 'future' });
    expect(storage.values.size).toBe(0);
  });

  it('без хранилища восстановление считает, что черновика нет', () => {
    expect(restoreSceneDraft(PARTY, BASE.id, BASE, null)).toEqual({
      status: 'empty',
    });
  });
});
