import { describe, expect, it } from 'vitest';

import {
  SCENE_VIEW_DEFAULT,
  SCENE_ZOOM_MAX,
  SCENE_ZOOM_MIN,
  type SceneView,
} from '@/components/scene/scene-editor-types';
import {
  browserSceneViewStorage,
  readStoredSceneView,
  removeStoredSceneView,
  writeStoredSceneView,
} from '@/components/scene/scene-view-storage';

/**
 * Камера редактора в localStorage: тесты не зависят от браузерного
 * окружения — хранилище подменяется in-memory объектом, как у черновика
 * сцены. Кламп панорамы по контейнеру проверяет канвас; здесь — валидация
 * формы, поджатие масштаба и устойчивость к недоступному хранилищу.
 */

const PARTY = 'p_AAAAAAAAAA';
const OTHER_PARTY = 'p_BBBBBBBBBB';
const SCENE = 'sc_AAAAAAAAAA';
const OTHER_SCENE = 'sc_BBBBBBBBBB';

function keyOf(partyId: string, sceneId: string): string {
  return `dcs:scene-view:${partyId}:${sceneId}`;
}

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

function throwingStorage() {
  const fail = (): never => {
    throw new Error('storage unavailable');
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

describe('камера сцены в localStorage', () => {
  it('сохраняет и читает pan/zoom по ключу стола и сцены', () => {
    const storage = memoryStorage();
    const view: SceneView = { zoom: 1.75, panX: 120, panY: -40 };

    writeStoredSceneView(storage, PARTY, SCENE, view);

    expect([...storage.values.keys()]).toEqual([keyOf(PARTY, SCENE)]);
    expect(readStoredSceneView(storage, PARTY, SCENE)).toEqual(view);
  });

  it('перезапись заменяет камеру той же сцены, а не плодит записи', () => {
    const storage = memoryStorage();
    writeStoredSceneView(storage, PARTY, SCENE, {
      zoom: 1.5,
      panX: 10,
      panY: 20,
    });
    writeStoredSceneView(storage, PARTY, SCENE, {
      zoom: 2.5,
      panX: -30,
      panY: 40,
    });

    expect(storage.values.size).toBe(1);
    expect(readStoredSceneView(storage, PARTY, SCENE)).toEqual({
      zoom: 2.5,
      panX: -30,
      panY: 40,
    });
  });

  it('не путает сцены одного стола и одинаковые id разных столов', () => {
    const storage = memoryStorage();
    writeStoredSceneView(storage, PARTY, SCENE, {
      zoom: 1.25,
      panX: 1,
      panY: 2,
    });
    writeStoredSceneView(storage, PARTY, OTHER_SCENE, {
      zoom: 2,
      panX: 3,
      panY: 4,
    });
    writeStoredSceneView(storage, OTHER_PARTY, SCENE, {
      zoom: 3,
      panX: 5,
      panY: 6,
    });

    expect(readStoredSceneView(storage, PARTY, SCENE)).toEqual({
      zoom: 1.25,
      panX: 1,
      panY: 2,
    });
    expect(readStoredSceneView(storage, PARTY, OTHER_SCENE)).toEqual({
      zoom: 2,
      panX: 3,
      panY: 4,
    });
    expect(readStoredSceneView(storage, OTHER_PARTY, SCENE)).toEqual({
      zoom: 3,
      panX: 5,
      panY: 6,
    });
    expect(readStoredSceneView(storage, PARTY, 'sc_UNKNOWN001')).toBeNull();
  });

  it('поджимает zoom в SCENE_ZOOM_MIN..MAX при чтении и записи', () => {
    const storage = memoryStorage();
    storage.setItem(
      keyOf(PARTY, SCENE),
      JSON.stringify({ zoom: 99, panX: 5, panY: -5 }),
    );
    expect(readStoredSceneView(storage, PARTY, SCENE)).toEqual({
      zoom: SCENE_ZOOM_MAX,
      panX: 5,
      panY: -5,
    });

    storage.setItem(
      keyOf(PARTY, SCENE),
      JSON.stringify({ zoom: 0.01, panX: 0, panY: 0 }),
    );
    expect(readStoredSceneView(storage, PARTY, SCENE)?.zoom).toBe(
      SCENE_ZOOM_MIN,
    );

    // Границы диапазона и панорама (её ограничивает clampPan по контейнеру)
    // проходят без изменений.
    storage.setItem(
      keyOf(PARTY, SCENE),
      JSON.stringify({
        zoom: SCENE_ZOOM_MIN,
        panX: -500.5,
        panY: 700,
      }),
    );
    expect(readStoredSceneView(storage, PARTY, SCENE)).toEqual({
      zoom: SCENE_ZOOM_MIN,
      panX: -500.5,
      panY: 700,
    });

    writeStoredSceneView(storage, PARTY, SCENE, {
      zoom: 99,
      panX: 1,
      panY: 2,
    });
    expect(readStoredSceneView(storage, PARTY, SCENE)).toEqual({
      zoom: SCENE_ZOOM_MAX,
      panX: 1,
      panY: 2,
    });
  });

  it('отбрасывает битый JSON и невалидную форму записи', () => {
    const storage = memoryStorage();
    const invalid = [
      '{не json',
      'null',
      '[]',
      '42',
      '"view"',
      '{"zoom":1,"panX":0}',
      '{"zoom":"2","panX":0,"panY":0}',
      '{"zoom":1,"panX":"0","panY":0}',
      '{"zoom":1,"panX":0,"panY":null}',
      '{"zoom":null,"panX":0,"panY":0}',
      // JSON.parse("1e999") даёт Infinity — он не должен пройти проверку.
      '{"zoom":1e999,"panX":0,"panY":0}',
      '{"zoom":1,"panX":1e999,"panY":0}',
    ];

    for (const raw of invalid) {
      storage.setItem(keyOf(PARTY, SCENE), raw);
      expect(readStoredSceneView(storage, PARTY, SCENE), raw).toBeNull();
    }
  });

  it('не пишет в хранилище нечисловой или бесконечный вид', () => {
    const storage = memoryStorage();
    writeStoredSceneView(storage, PARTY, SCENE, {
      zoom: Number.NaN,
      panX: 0,
      panY: 0,
    });
    writeStoredSceneView(storage, PARTY, SCENE, {
      zoom: 1,
      panX: Number.POSITIVE_INFINITY,
      panY: 0,
    });
    writeStoredSceneView(storage, PARTY, SCENE, {
      zoom: 1,
      panX: 0,
      panY: Number.NEGATIVE_INFINITY,
    });

    expect(storage.values.size).toBe(0);
    expect(readStoredSceneView(storage, PARTY, SCENE)).toBeNull();
  });

  it('удаляет запись сцены, не трогая остальные', () => {
    const storage = memoryStorage();
    writeStoredSceneView(storage, PARTY, SCENE, SCENE_VIEW_DEFAULT);
    writeStoredSceneView(storage, PARTY, OTHER_SCENE, {
      zoom: 2,
      panX: 0,
      panY: 0,
    });

    removeStoredSceneView(storage, PARTY, SCENE);

    expect(readStoredSceneView(storage, PARTY, SCENE)).toBeNull();
    expect(readStoredSceneView(storage, PARTY, OTHER_SCENE)).toEqual({
      zoom: 2,
      panX: 0,
      panY: 0,
    });
    expect(() =>
      removeStoredSceneView(storage, PARTY, 'sc_MISSING001'),
    ).not.toThrow();
  });

  it('без localStorage молчит, а не падает', () => {
    expect(readStoredSceneView(null, PARTY, SCENE)).toBeNull();
    expect(() =>
      writeStoredSceneView(null, PARTY, SCENE, SCENE_VIEW_DEFAULT),
    ).not.toThrow();
    expect(() => removeStoredSceneView(null, PARTY, SCENE)).not.toThrow();
  });

  it('ошибки хранилища (приватный режим/квота) не всплывают наружу', () => {
    const broken = throwingStorage();

    expect(readStoredSceneView(broken, PARTY, SCENE)).toBeNull();
    expect(() =>
      writeStoredSceneView(broken, PARTY, SCENE, SCENE_VIEW_DEFAULT),
    ).not.toThrow();
    expect(() => removeStoredSceneView(broken, PARTY, SCENE)).not.toThrow();
  });

  it('без window (SSR) браузерное хранилище недоступно', () => {
    // Файл идёт в node-окружении: обращение к window в безопасности обёрнуто.
    expect(browserSceneViewStorage()).toBeNull();
  });
});
