import { describe, expect, it } from 'vitest';

import {
  clearSceneDraft,
  saveSceneDraft,
  takeSceneDraft,
} from '@/components/parties/scene-draft-storage';

import { makeTestScene } from '@tests/support/scene-fixtures';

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

const PARTY = 'p_AAAAAAAAAA';

describe('черновик сцены в sessionStorage', () => {
  it('сохраняет и забирает черновик с удалением из хранилища', () => {
    const storage = memoryStorage();
    const scene = makeTestScene({ name: 'Гнездо' });

    saveSceneDraft(PARTY, scene, storage);
    expect(storage.values.size).toBe(1);

    expect(takeSceneDraft(PARTY, scene.id, storage)).toMatchObject({
      name: 'Гнездо',
    });
    // Забрали — запись удалена, второй раз её нет.
    expect(takeSceneDraft(PARTY, scene.id, storage)).toBeNull();
  });

  it('не путает сцены одного стола', () => {
    const storage = memoryStorage();
    const first = makeTestScene({ id: 'sc_AAAAAAAAAA', name: 'Первая' });
    const second = makeTestScene({ id: 'sc_BBBBBBBBBB', name: 'Вторая' });

    saveSceneDraft(PARTY, first, storage);
    saveSceneDraft(PARTY, second, storage);

    expect(takeSceneDraft(PARTY, 'sc_AAAAAAAAAA', storage)).toMatchObject({
      name: 'Первая',
    });
    expect(takeSceneDraft(PARTY, 'sc_BBBBBBBBBB', storage)).toMatchObject({
      name: 'Вторая',
    });
  });

  it('удаляет черновик по clearSceneDraft', () => {
    const storage = memoryStorage();
    const scene = makeTestScene();
    saveSceneDraft(PARTY, scene, storage);
    clearSceneDraft(PARTY, scene.id, storage);
    expect(storage.values.size).toBe(0);
  });

  it('битый JSON не роняет восстановление', () => {
    const storage = memoryStorage();
    const scene = makeTestScene();
    storage.setItem(`dcs:scene-draft:${PARTY}:${scene.id}`, '{не json');
    expect(takeSceneDraft(PARTY, scene.id, storage)).toBeNull();
  });

  it('без хранилища молчит, а не падает', () => {
    const scene = makeTestScene();
    expect(() => saveSceneDraft(PARTY, scene, null)).not.toThrow();
    expect(takeSceneDraft(PARTY, scene.id, null)).toBeNull();
    expect(() => clearSceneDraft(PARTY, scene.id, null)).not.toThrow();
  });
});
