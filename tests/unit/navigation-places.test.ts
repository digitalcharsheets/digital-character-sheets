import { describe, expect, it } from 'vitest';

import {
  EMPTY_NAVIGATION_STATE,
  initialState,
  normalizePlace,
  placeForHref,
  popPlaceAt,
  readHistoryIndex,
  readNavigationState,
  resolveBackTarget,
  withHistoryIndex,
  writeNavigationState,
} from '@/lib/navigation-trail';
import { parentRoute } from '@/lib/routes';

/**
 * Места, холодный fallback и хранилище: нормализация адресов, служебные
 * экраны, `parentRoute`, `?from=`, чтение/запись стека и `dcsIdx`.
 * Последовательности переходов и тёплый резолв — в `navigation-trail.test.ts`.
 */

const STORAGE_KEY = 'dcs.nav.places.v2';
const INDEX_KEY = 'dcsIdx';

function memoryStorage(initial?: string): Storage {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(STORAGE_KEY, initial);
  return {
    get length() {
      return data.size;
    },
    clear: () => {
      data.clear();
    },
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('normalizePlace', () => {
  it('оставляет pathname+search и убирает hash', () => {
    expect(normalizePlace('/settings')).toBe('/settings');
    expect(normalizePlace('/tables/p_1?tab=journal')).toBe(
      '/tables/p_1?tab=journal',
    );
    expect(normalizePlace('/docs/a#section')).toBe('/docs/a');
    expect(normalizePlace('/tables/p_1?tab=scenes#map')).toBe(
      '/tables/p_1?tab=scenes',
    );
  });

  it('принимает абсолютный URL только своего origin', () => {
    expect(
      normalizePlace(
        'https://dcs.test/tables/p_1?tab=notes',
        'https://dcs.test',
      ),
    ).toBe('/tables/p_1?tab=notes');
    expect(
      normalizePlace('https://evil.test/tables/p_1', 'https://dcs.test'),
    ).toBeNull();
  });

  it('отбрасывает protocol-relative, обратные слэши и чужие схемы', () => {
    expect(normalizePlace('//evil.example/x')).toBeNull();
    expect(normalizePlace('/\\evil.example/x')).toBeNull();
    expect(normalizePlace('javascript:alert(1)')).toBeNull();
    expect(normalizePlace('https://evil.test/x')).toBeNull();
    expect(normalizePlace('')).toBeNull();
  });
});

describe('места и служебные экраны', () => {
  it('служебные, ошибки и киоск — не места', () => {
    for (const href of [
      '/login',
      '/login?next=%2Fcharacter%2Fx',
      '/reset-password',
      '/verify-email',
      '/maintenance',
      '/error/403',
      '/display/token',
    ]) {
      expect(placeForHref(href), href).toBeNull();
    }
  });

  it('столы, листы, join и docs — места', () => {
    for (const href of [
      '/',
      '/tables/p_1?tab=journal',
      '/character/x/history',
      '/join/K7F2Q9',
      '/docs/architecture',
      '/new?game=dnd',
      '/share/token',
    ]) {
      expect(placeForHref(href), href).toBe(href);
    }
  });
});

describe('resolveBackTarget: холодный вход (parentRoute / override)', () => {
  it('закладка на стол → /tables', () => {
    expect(
      resolveBackTarget({
        state: initialState('/tables/p_1'),
        currentHref: '/tables/p_1',
      }),
    ).toEqual({ href: '/tables', kind: 'replace' });
  });

  it('закладка на историю → лист', () => {
    expect(
      resolveBackTarget({
        state: initialState('/character/x/history'),
        currentHref: '/character/x/history',
      }),
    ).toEqual({ href: '/character/x', kind: 'replace' });
  });

  it('закладка на read-only лист → стол', () => {
    expect(
      resolveBackTarget({
        state: initialState('/tables/p_1/character/m_1/c_1'),
        currentHref: '/tables/p_1/character/m_1/c_1',
      }),
    ).toEqual({ href: '/tables/p_1', kind: 'replace' });
  });

  it('закладка на /new/manual → /new', () => {
    expect(
      resolveBackTarget({
        state: initialState('/new/manual'),
        currentHref: '/new/manual',
      }),
    ).toEqual({ href: '/new', kind: 'replace' });
  });

  it('холодный /settings?from=/character/x → override', () => {
    expect(
      resolveBackTarget({
        state: initialState('/settings'),
        currentHref: '/settings',
        override: '/character/x',
      }),
    ).toEqual({ href: '/character/x', kind: 'replace' });
  });

  it('холодный /settings?from=/ → главная как явная цель', () => {
    expect(
      resolveBackTarget({
        state: initialState('/settings'),
        currentHref: '/settings',
        override: '/',
      }),
    ).toEqual({ href: '/', kind: 'replace' });
  });

  it('override на служебный маршрут не показывается', () => {
    expect(
      resolveBackTarget({
        state: initialState('/settings'),
        currentHref: '/settings',
        override: '/login',
      }),
    ).toBeNull();
  });

  it('override на текущую страницу не показывается', () => {
    expect(
      resolveBackTarget({
        state: initialState('/settings'),
        currentHref: '/settings',
        override: '/settings',
      }),
    ).toBeNull();
  });

  it('верхнеуровневая страница без родителя — без стрелки', () => {
    for (const href of [
      '/character/x',
      '/share/token',
      '/archive',
      '/tables',
    ]) {
      expect(
        resolveBackTarget({
          state: initialState(href),
          currentHref: href,
        }),
        href,
      ).toBeNull();
    }
  });

  it('после сброса (cursor -1) стрелки нет до следующей навигации', () => {
    expect(
      resolveBackTarget({
        state: EMPTY_NAVIGATION_STATE,
        currentHref: '/tables/p_1',
      }),
    ).toBeNull();
  });
});

describe('readHistoryIndex / withHistoryIndex', () => {
  it('читает только целые числа и сохраняет поля Next', () => {
    expect(readHistoryIndex(null)).toBeNull();
    expect(readHistoryIndex({})).toBeNull();
    expect(readHistoryIndex({ [INDEX_KEY]: '2' })).toBeNull();
    expect(readHistoryIndex({ [INDEX_KEY]: 2.5 })).toBeNull();
    expect(readHistoryIndex({ [INDEX_KEY]: 3 })).toBe(3);

    const state = withHistoryIndex(
      { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: 1 } },
      4,
    );
    expect(state).toMatchObject({
      __NA: true,
      [INDEX_KEY]: 4,
    });
  });
});

describe('readNavigationState / writeNavigationState', () => {
  it('пустой/сброшенный стек не хранится', () => {
    const storage = memoryStorage();
    writeNavigationState(storage, EMPTY_NAVIGATION_STATE);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('переживает round-trip, включая не-места', () => {
    const storage = memoryStorage();
    const state = {
      places: ['/', '/login', '/tables/p_1?tab=journal'],
      cursor: 2,
    };
    // /login в сохранённом стеке нормализуется в null — место не должно
    // вернуться после перезагрузки даже из подменённого хранилища.
    writeNavigationState(storage, state);
    expect(readNavigationState(storage)).toEqual({
      places: ['/', null, '/tables/p_1?tab=journal'],
      cursor: 2,
    });
  });

  it('битый JSON и неверная форма чистят ключ', () => {
    for (const raw of [
      '{not json',
      '{"places":"/"}',
      '[]',
      '{"places":[],"cursor":0}',
    ]) {
      const storage = memoryStorage(raw);
      expect(readNavigationState(storage), raw).toBeNull();
      expect(storage.getItem(STORAGE_KEY), raw).toBeNull();
    }
  });

  it('опасные и внешние адреса в хранилище не становятся местом', () => {
    const storage = memoryStorage(
      JSON.stringify({
        v: 2,
        places: ['/', '//evil.example/x', '/\\evil.example/y', '/login'],
        cursor: 3,
      }),
    );
    expect(readNavigationState(storage)).toEqual({
      places: ['/', null, null, null],
      cursor: 3,
    });
  });

  it('курсор вне диапазона считается порчей', () => {
    const storage = memoryStorage(
      JSON.stringify({ v: 2, places: ['/'], cursor: 5 }),
    );
    expect(readNavigationState(storage)).toBeNull();
  });
});

describe('parentRoute', () => {
  it('знает только существующие родительские страницы', () => {
    expect(parentRoute('/new/manual')).toBe('/new');
    expect(parentRoute('/character/x/history')).toBe('/character/x');
    expect(parentRoute('/tables/new')).toBe('/tables');
    expect(parentRoute('/tables/p_1')).toBe('/tables');
    expect(parentRoute('/tables/p_1/character/m_1/c_1')).toBe('/tables/p_1');
    expect(parentRoute('/tables/p_1/run')).toBe('/tables/p_1');
    expect(parentRoute('/tables/p_1/gm')).toBe('/tables/p_1');

    // Равноправные вкладки/корневые страницы — без родителя.
    expect(parentRoute('/admin/mail')).toBeNull();
    expect(parentRoute('/admin/users')).toBeNull();
    expect(parentRoute('/archive')).toBeNull();
    expect(parentRoute('/tables')).toBeNull();
    expect(parentRoute('/share/token')).toBeNull();
    expect(parentRoute('/character/x')).toBeNull();
    expect(parentRoute('/stats-editor')).toBeNull();
    expect(parentRoute('/docs/getting-started')).toBeNull();
    expect(parentRoute('/join/K7F2Q9')).toBeNull();
    expect(parentRoute('/')).toBeNull();
  });
});
