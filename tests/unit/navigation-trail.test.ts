import { describe, expect, it } from 'vitest';

import {
  EMPTY_NAVIGATION_STATE,
  findPreviousIndex,
  initialState,
  invalidateCurrentPlace,
  popPlaceAt,
  previousValidIndex,
  pushPlaceAt,
  replacePlaceAt,
  resolveBackTarget,
  type NavigationState,
} from '@/lib/navigation-trail';

const TRAIL_LIMIT = 200;

/**
 * Правила возврата «назад»: стек мест синхронизирован с историей браузера.
 * Тесты сторожат именно последовательности переходов, а не одиночные вызовы:
 * главный дефект прежней модели — после возврата стрелка вела вперёд.
 * Места/холодный fallback/хранилище — в `navigation-places.test.ts`.
 */

/** Последовательность переходов «как в браузере»: push + cursor. */
function move(
  state: NavigationState,
  href: string,
  kind: 'push' | 'replace' = 'push',
): NavigationState {
  if (kind === 'push') return pushPlaceAt(state, href, state.cursor + 1);
  return replacePlaceAt(state, href, state.cursor);
}

describe('pushPlaceAt / replacePlaceAt', () => {
  it('новый переход добавляет место, а хвост «вперёд» стирается', () => {
    let state = initialState('/');
    state = move(state, '/tables/p_1');
    state = move(state, '/tables/p_1/history');
    state = popPlaceAt(state, '/tables/p_1', 1);
    // Шаг назад не стирает «вперёд» — его стирает только новый переход.
    expect(state).toEqual({
      places: ['/', '/tables/p_1', '/tables/p_1/history'],
      cursor: 1,
    });
    // Переход из середины истории отбрасывает бывший хвост.
    state = move(state, '/archive');
    expect(state).toEqual({
      places: ['/', '/tables/p_1', '/archive'],
      cursor: 2,
    });
  });

  it('служебный экран занимает запись истории, но не становится местом', () => {
    let state = initialState('/');
    state = move(state, '/login?next=%2F');
    expect(state).toEqual({ places: ['/', null], cursor: 1 });
    state = popPlaceAt(state, '/', 0);
    expect(state).toEqual({ places: ['/', null], cursor: 0 });
  });

  it('replace обновляет текущую запись без нового шага', () => {
    let state = initialState('/tables/p_1');
    state = move(state, '/tables/p_1?tab=characters', 'replace');
    expect(state).toEqual({
      places: ['/tables/p_1?tab=characters'],
      cursor: 0,
    });
  });

  it('replace после сброса начинает стек заново', () => {
    const state = replacePlaceAt(EMPTY_NAVIGATION_STATE, '/', 0);
    expect(state).toEqual({ places: ['/'], cursor: 0 });
  });

  it('хвост стека ограничен', () => {
    let state = initialState('/archive');
    for (let index = 0; index < TRAIL_LIMIT + 5; index += 1) {
      state = pushPlaceAt(state, `/x?page=${index}`, state.cursor + 1);
    }
    expect(state.places).toHaveLength(TRAIL_LIMIT);
    expect(state.cursor).toBe(TRAIL_LIMIT - 1);
    expect(state.places.at(-1)).toBe(`/x?page=${TRAIL_LIMIT + 4}`);
  });
});

describe('popPlaceAt', () => {
  it('восстанавливает курсор и место по индексу записи', () => {
    const state = {
      places: ['/', '/tables/p_1', '/tables/p_1?tab=characters'],
      cursor: 2,
    };
    expect(popPlaceAt(state, '/tables/p_1', 1)).toEqual({
      places: ['/', '/tables/p_1', '/tables/p_1?tab=characters'],
      cursor: 1,
    });
  });

  it('неизвестный индекс — безопасный fallback на текущую страницу', () => {
    const state = { places: ['/', '/tables/p_1'], cursor: 1 };
    expect(popPlaceAt(state, '/archive', 7)).toEqual({
      places: ['/archive'],
      cursor: 0,
    });
  });

  it('переход на служебную запись не делает её местом', () => {
    const state = { places: ['/', '/tables/p_1'], cursor: 1 };
    expect(popPlaceAt(state, '/login', 0)).toEqual({
      places: [null, '/tables/p_1'],
      cursor: 0,
    });
  });
});

describe('invalidateCurrentPlace', () => {
  it('ошибка/404 перестаёт быть целью, курсор остаётся на месте', () => {
    const state = {
      places: ['/character/x', '/broken', '/about'],
      cursor: 1,
    };
    expect(invalidateCurrentPlace(state)).toEqual({
      places: ['/character/x', null, '/about'],
      cursor: 1,
    });
    expect(previousValidIndex(invalidateCurrentPlace(state))).toBe(0);
  });

  it('повторный вызов не меняет состояние', () => {
    const state = { places: ['/character/x', null], cursor: 1 };
    expect(invalidateCurrentPlace(state)).toBe(state);
  });
});

describe('findPreviousIndex', () => {
  const state = {
    places: ['/', '/tables/p_1?tab=characters', '/character/x'],
    cursor: 2,
  };

  it('находит точное предыдущее место', () => {
    expect(findPreviousIndex(state, '/tables/p_1?tab=characters')).toBe(1);
    expect(findPreviousIndex(state, '/')).toBe(0);
    expect(findPreviousIndex(state, '/archive')).toBeNull();
  });

  it('без query ищет ближайшее предыдущее с тем же pathname (вкладка стола)', () => {
    expect(findPreviousIndex(state, '/tables/p_1')).toBe(1);
    // С query — только точное совпадение: иначе чужая вкладка/слой.
    expect(findPreviousIndex(state, '/tables/p_1?tab=journal')).toBeNull();
  });

  it('пропускает не-места', () => {
    const withError = {
      places: ['/character/x', null, '/archive'],
      cursor: 2,
    };
    expect(findPreviousIndex(withError, '/character/x')).toBe(0);
  });

  it('не уводит в другой query той же страницы (archived-вид)', () => {
    const state = {
      places: ['/tables?archived=1', '/tables?other=1'],
      cursor: 1,
    };
    expect(findPreviousIndex(state, '/tables')).toBeNull();
  });
});

describe('resolveBackTarget: тёплый сценарий (история важнее override)', () => {
  it('дашборд → стол → назад = дашборд', () => {
    expect(
      resolveBackTarget({
        state: { places: ['/', '/tables/p_1'], cursor: 1 },
        currentHref: '/tables/p_1',
      }),
    ).toEqual({ href: '/', kind: 'history', index: 0 });
  });

  it('архив → стол → назад = архив с вкладкой', () => {
    expect(
      resolveBackTarget({
        state: {
          places: ['/archive?tab=tables', '/tables/p_1'],
          cursor: 1,
        },
        currentHref: '/tables/p_1',
      }),
    ).toEqual({ href: '/archive?tab=tables', kind: 'history', index: 0 });
  });

  it('стол → лист → назад = стол с исходной вкладкой', () => {
    expect(
      resolveBackTarget({
        state: {
          places: [
            '/tables/p_1?tab=characters',
            '/tables/p_1/character/m_1/c_1',
          ],
          cursor: 1,
        },
        currentHref: '/tables/p_1/character/m_1/c_1',
      }),
    ).toEqual({
      href: '/tables/p_1?tab=characters',
      kind: 'history',
      index: 0,
    });
  });

  it('после шага назад стрелка не смотрит вперёд', () => {
    // /character/x -> history -> Back: курсор на листе, предыдущее — характер.
    const state = {
      places: ['/character/x', '/character/x/history'],
      cursor: 0,
    };
    expect(
      resolveBackTarget({ state, currentHref: '/character/x' }),
    ).toBeNull();
    // Холодный вход в историю -> Back заменяет запись листом, курсор 0.
    const cold = popPlaceAt(
      initialState('/character/x/history'),
      '/character/x',
      null,
    );
    expect(
      resolveBackTarget({ state: cold, currentHref: '/character/x' }),
    ).toBeNull();
  });

  it('override игнорируется в тёплом сценарии: настройки с вкладкой ведут на прошлую вкладку', () => {
    const state = {
      places: [
        '/character/x',
        '/settings?tab=account',
        '/settings?tab=security',
      ],
      cursor: 2,
    };
    expect(
      resolveBackTarget({
        state,
        currentHref: '/settings?tab=security',
        override: '/character/x',
      }),
    ).toEqual({
      href: '/settings?tab=account',
      kind: 'history',
      index: 1,
    });
  });

  it('на главной стрелки нет всегда', () => {
    expect(
      resolveBackTarget({
        state: { places: ['/archive', '/'], cursor: 1 },
        currentHref: '/',
      }),
    ).toBeNull();
  });

  it('back: false запрещает кнопку', () => {
    expect(
      resolveBackTarget({
        state: { places: ['/', '/new'], cursor: 1 },
        currentHref: '/new',
        override: false,
      }),
    ).toBeNull();
  });

  it('служебный экран/ошибка не показывают стрелку', () => {
    for (const currentHref of [
      '/login',
      '/reset-password',
      '/verify-email',
      '/maintenance',
      '/error/403',
      '/display/token',
    ]) {
      expect(
        resolveBackTarget({
          state: { places: ['/archive', currentHref], cursor: 1 },
          currentHref,
        }),
        currentHref,
      ).toBeNull();
    }
  });

  it('дубль текущего места в предыдущей записи не даёт стрелку на себя', () => {
    expect(
      resolveBackTarget({
        state: { places: ['/tables/p_1', '/tables/p_1'], cursor: 1 },
        currentHref: '/tables/p_1',
      }),
    ).toBeNull();
  });

  it('пропускает не-места и ведёт к последнему валидному', () => {
    expect(
      resolveBackTarget({
        state: { places: ['/', null, '/archive'], cursor: 2 },
        currentHref: '/archive',
      }),
    ).toEqual({ href: '/', kind: 'history', index: 0 });
  });
});
