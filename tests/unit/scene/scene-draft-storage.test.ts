import { describe, expect, it } from 'vitest';

import {
  clearSceneDraft,
  saveSceneDraft,
  takeSceneDraft,
} from '@/components/scene/scene-draft-storage';
import { SCENE_SCHEMA_VERSION } from '@/lib/scene';

import {
  DRAFT_BASE as BASE,
  draftV,
} from '@tests/support/scene-draft-fixtures';
import { makeTestScene } from '@tests/support/scene-fixtures';

/**
 * Черновик сцены в sessionStorage: тонкое сырое хранилище (ключ, TTL,
 * удаление при чтении, устойчивость к ошибкам storage). Версию, legacy-
 * геометрию и применимость к серверной ревизии проверяет
 * `scene-draft-restore.test.ts` через `scene-draft-upgrade.ts`.
 */

const PARTY = 'p_AAAAAAAAAA';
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
