import { describe, expect, it } from 'vitest';

import {
  navigationPlace,
  readTrail,
  recordPlace,
  resolveBackHref,
  toHref,
  writeTrail,
} from '@/lib/navigation-trail';
import { parentRoute } from '@/lib/routes';

/**
 * Правила умной кнопки «назад». Тест сторожит именно предикат видимости:
 * стрелка нужна только там, где её цель не `/` (логотип уже ведёт домой) и не
 * текущий экран. Ошибка здесь — либо дубль логотипа, либо кнопка, ведущая в
 * никуда, поэтому таблица повторяет сценарии из постановки.
 */

/** Контракт хранилища: ключ версионирован, лимит — часть поведения. */
const STORAGE_KEY = 'dcs.nav.trail.v1';
const TRAIL_LIMIT = 20;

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

describe('toHref', () => {
  it('склеивает путь и query, не трогая hash', () => {
    expect(toHref('/settings')).toBe('/settings');
    expect(toHref('/settings', '')).toBe('/settings');
    expect(toHref('/settings', '?')).toBe('/settings');
    expect(toHref('/settings', '?tab=security')).toBe('/settings?tab=security');
    expect(toHref('/settings', 'tab=security')).toBe('/settings?tab=security');
  });
});

describe('navigationPlace', () => {
  it('вкладки и состояние экрана стола не считаются местом', () => {
    // Вкладка — состояние экрана: и трейл, и «назад» видят одну страницу.
    expect(navigationPlace('/tables/p_1', '?tab=journal')).toBe('/tables/p_1');
    expect(navigationPlace('/tables/p_1', '?tab=journal&session=new')).toBe(
      '/tables/p_1',
    );
    expect(navigationPlace('/tables/p_1', '?welcome=1')).toBe('/tables/p_1');
  });

  it('чужие query не трогает', () => {
    expect(navigationPlace('/tables/p_1', '?from=archive')).toBe(
      '/tables/p_1?from=archive',
    );
    expect(navigationPlace('/tables/p_1', '?from=archive&tab=notes')).toBe(
      '/tables/p_1?from=archive',
    );
    // Вкладки админки — самостоятельные экраны: их query остаётся местом.
    expect(navigationPlace('/settings', '?tab=security')).toBe(
      '/settings?tab=security',
    );
    // Список столов не путается со столом.
    expect(navigationPlace('/tables', '?tab=archived')).toBe(
      '/tables?tab=archived',
    );
    expect(navigationPlace('/tables/new', '?tab=x')).toBe('/tables/new?tab=x');
  });
});

describe('recordPlace', () => {
  it('новый экран добавляет шаг', () => {
    expect(recordPlace([], '/')).toEqual(['/']);
    expect(recordPlace(['/'], '/character/x')).toEqual(['/', '/character/x']);
  });

  it('тот же экран не создаёт шаг и возвращает тот же массив', () => {
    const trail = ['/', '/character/x'];
    expect(recordPlace(trail, '/character/x')).toBe(trail);
  });

  it('возврат ровно на предыдущий пункт — это шаг назад, а не новый визит', () => {
    expect(recordPlace(['/', '/character/x'], '/')).toEqual(['/']);
    expect(
      recordPlace(
        ['/', '/character/x', '/character/x/history'],
        '/character/x',
      ),
    ).toEqual(['/', '/character/x']);
  });

  it('служебный экран в трейл не пишется', () => {
    expect(recordPlace(['/'], '/login')).toEqual(['/']);
    expect(recordPlace([], '/error/403')).toEqual([]);
  });

  it('хвост трейла ограничен', () => {
    let trail: string[] = [];
    for (let index = 0; index < TRAIL_LIMIT + 5; index += 1) {
      trail = recordPlace(trail, `/archive?page=${index}`);
    }
    expect(trail).toHaveLength(TRAIL_LIMIT);
    expect(trail.at(-1)).toBe(`/archive?page=${TRAIL_LIMIT + 4}`);
    expect(trail.at(0)).toBe('/archive?page=5');
  });
});

describe('parentRoute', () => {
  it('знает только существующие родительские страницы', () => {
    expect(parentRoute('/new/manual')).toBe('/new');
    expect(parentRoute('/character/x/history')).toBe('/character/x');
    // Столы: список — родитель для мастера/карточки, стол — для листа игрока.
    expect(parentRoute('/tables/new')).toBe('/tables');
    expect(parentRoute('/tables/p_1')).toBe('/tables');
    expect(parentRoute('/tables/p_1/character/m_1/c_1')).toBe('/tables/p_1');

    // Вкладки админки равноправны: на первом экране любого из них стрелки нет.
    expect(parentRoute('/admin/mail')).toBeNull();
    expect(parentRoute('/admin/users')).toBeNull();
    expect(parentRoute('/admin/manage')).toBeNull();

    // Родителя-страницы нет: кнопка не должна вести на 404.
    expect(parentRoute('/share/token')).toBeNull();
    expect(parentRoute('/character/x')).toBeNull();
    expect(parentRoute('/archive')).toBeNull();
    expect(parentRoute('/')).toBeNull();
    expect(parentRoute('/docs/getting-started')).toBeNull();
    expect(parentRoute('/join/K7F2Q9')).toBeNull();
  });
});

describe('resolveBackHref', () => {
  const cases: Array<{
    label: string;
    trail: string[];
    pathname: string;
    search?: string;
    override?: string | false;
    allowHome?: boolean;
    expected: string | null;
  }> = [
    {
      label: 'на главной стрелки нет в принципе',
      trail: ['/'],
      pathname: '/',
      expected: null,
    },
    {
      label: 'главная → лист: цель совпадает с логотипом',
      trail: ['/', '/character/x'],
      pathname: '/character/x',
      expected: null,
    },
    {
      label: 'главная → лист → история: возврат на лист',
      trail: ['/', '/character/x', '/character/x/history'],
      pathname: '/character/x/history',
      expected: '/character/x',
    },
    {
      label: 'вернулись на лист с истории: назад, а не вперёд',
      trail: ['/', '/character/x', '/character/x/history'],
      pathname: '/character/x',
      expected: null,
    },
    {
      label: 'главная → админка: стрелки нет',
      trail: ['/', '/admin'],
      pathname: '/admin',
      expected: null,
    },
    {
      label: 'админка → users: возврат на обзор',
      trail: ['/', '/admin', '/admin/users'],
      pathname: '/admin/users',
      expected: '/admin',
    },
    {
      label: 'users → mail: возврат на прошлую вкладку, а не на обзор',
      trail: ['/', '/admin', '/admin/users', '/admin/mail'],
      pathname: '/admin/mail',
      expected: '/admin/users',
    },
    {
      label: 'прямой заход во вкладку админки: стрелки нет',
      trail: [],
      pathname: '/admin/mail',
      expected: null,
    },
    {
      label: 'прямой заход на лист: родителя нет',
      trail: [],
      pathname: '/character/x',
      expected: null,
    },
    {
      label: 'прямой заход в историю: родитель — лист',
      trail: [],
      pathname: '/character/x/history',
      expected: '/character/x',
    },
    {
      label: 'гостевая ссылка: родителя нет',
      trail: [],
      pathname: '/share/token',
      expected: null,
    },
    {
      label: 'главная → архив: цель совпадает с логотипом',
      trail: ['/', '/archive'],
      pathname: '/archive',
      expected: null,
    },
    {
      label: 'с листа в настройки: возврат на лист',
      trail: ['/', '/character/x', '/settings'],
      pathname: '/settings',
      expected: '/character/x',
    },
    {
      label: 'вкладки query считаются местом',
      trail: ['/', '/settings?tab=account'],
      pathname: '/settings',
      search: '?tab=security',
      expected: '/settings?tab=account',
    },
    {
      label: 'текущая страница ещё не записана — это не мешает',
      trail: ['/archive'],
      pathname: '/settings',
      expected: '/archive',
    },
    {
      label: 'служебный экран стрелку не показывает',
      trail: ['/', '/settings'],
      pathname: '/login',
      expected: null,
    },
    {
      label: 'стол из дашборда: со стрелкой на главную',
      trail: ['/', '/tables/p_1'],
      pathname: '/tables/p_1',
      allowHome: true,
      expected: '/',
    },
    {
      label: 'стол из дашборда без флага: стрелки нет',
      trail: ['/', '/tables/p_1'],
      pathname: '/tables/p_1',
      expected: null,
    },
    {
      label: 'стол с вкладкой: стрелка ведёт на прошлую страницу',
      trail: ['/', '/archive', '/tables/p_1'],
      pathname: '/tables/p_1',
      search: '?tab=journal',
      expected: '/archive',
    },
    {
      label: 'явный override перебивает трейл',
      trail: ['/', '/archive'],
      pathname: '/settings',
      override: '/character/x',
      expected: '/character/x',
    },
    {
      label: 'override на текущую страницу не показывается',
      trail: ['/archive'],
      pathname: '/settings',
      override: '/settings',
      expected: null,
    },
    {
      label: 'override false запрещает кнопку',
      trail: ['/', '/archive', '/settings'],
      pathname: '/settings',
      override: false,
      expected: null,
    },
  ];

  it.each(cases)(
    '$label',
    ({ trail, pathname, search, override, allowHome, expected }) => {
      expect(
        resolveBackHref({ trail, pathname, search, override, allowHome }),
      ).toBe(expected);
    },
  );
});

describe('readTrail / writeTrail', () => {
  it('пустой трейл не хранится', () => {
    const storage = memoryStorage();
    writeTrail(storage, ['/']);
    expect(storage.getItem(STORAGE_KEY)).toBe('["/"]');

    writeTrail(storage, []);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('читает только абсолютные пути и обрезает хвост', () => {
    const long = Array.from(
      { length: TRAIL_LIMIT + 3 },
      (_, index) => `/archive?page=${index}`,
    );
    const storage = memoryStorage(
      JSON.stringify([...long, 'javascript:alert(1)', 42, null]),
    );
    const trail = readTrail(storage);
    expect(trail).toHaveLength(TRAIL_LIMIT);
    expect(trail).not.toContain('javascript:alert(1)');
    expect(trail.at(-1)).toBe(`/archive?page=${TRAIL_LIMIT + 2}`);
  });

  it('битый JSON не роняет старт и чистит ключ', () => {
    const storage = memoryStorage('{not json');
    expect(readTrail(storage)).toEqual([]);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('не-массив считается мусором', () => {
    const storage = memoryStorage('{"href":"/"}');
    expect(readTrail(storage)).toEqual([]);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('без хранилища (SSR, приватный режим) работает на пустом трейле', () => {
    expect(readTrail(null)).toEqual([]);
    expect(() => writeTrail(null, ['/'])).not.toThrow();
  });
});
