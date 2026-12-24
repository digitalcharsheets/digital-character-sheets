// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { installNavigationHistorySync } from '@/lib/navigation-history-sync';
import { findPreviousIndex, resolveBackTarget } from '@/lib/navigation-trail';
import {
  getTrailSnapshot,
  invalidateCurrentPlace,
  resetNavigationTrail,
} from '@/lib/navigation-trail-store';

/**
 * Интеграция стека мест с настоящим `history` (jsdom): push/replace/pop,
 * вкладки, слой, ошибки, сброс. Здесь проверяется то, что нельзя проверить на
 * чистых функциях: обёртки истории, индексы `dcsIdx` и восстановление после
 * browser Back/Forward.
 */

const INDEX_KEY = 'dcsIdx';

let cleanup: (() => void) | null = null;

async function back(delta = -1): Promise<void> {
  await new Promise<void>((resolve) => {
    const onPop = (): void => {
      window.removeEventListener('popstate', onPop);
      resolve();
    };
    window.addEventListener('popstate', onPop);
    window.history.go(delta);
  });
}

function target(href?: string, override?: string | false): string | null {
  const snapshot = getTrailSnapshot();
  return (
    resolveBackTarget({
      state: snapshot.state,
      currentHref: snapshot.currentHref,
      override,
      origin: window.location.origin,
    })?.href ?? null
  );
}

beforeEach(() => {
  cleanup?.();
  cleanup = null;
  window.sessionStorage.clear();
  resetNavigationTrail();
  cleanup = installNavigationHistorySync();
  // Инициализируем стек одной записью «/start» с индексом 0.
  window.history.replaceState(null, '', '/start');
});

afterEach(() => {
  cleanup?.();
  cleanup = null;
  window.sessionStorage.clear();
  resetNavigationTrail();
});

describe('navigation history sync', () => {
  it('push/replace/back/forward держат курсор и dcsIdx в согласии', async () => {
    window.history.pushState({ __NA: true, marker: 1 }, '', '/a');
    expect(getTrailSnapshot().state).toEqual({
      places: ['/start', '/a'],
      cursor: 1,
    });
    expect(window.history.state?.[INDEX_KEY]).toBe(1);

    // Вкладка/слой: replace меняет текущую запись, а не добавляет шаг.
    window.history.replaceState({ __NA: true }, '', '/a?tab=journal');
    expect(getTrailSnapshot().state).toEqual({
      places: ['/start', '/a?tab=journal'],
      cursor: 1,
    });
    expect(target()).toBe('/start');

    window.history.pushState({ __NA: true }, '', '/b');
    expect(getTrailSnapshot().state).toEqual({
      places: ['/start', '/a?tab=journal', '/b'],
      cursor: 2,
    });
    expect(target()).toBe('/a?tab=journal');

    await back();
    expect(window.location.pathname).toBe('/a');
    expect(window.location.search).toBe('?tab=journal');
    expect(getTrailSnapshot().state.cursor).toBe(1);
    expect(target()).toBe('/start');

    await back();
    expect(getTrailSnapshot().state.cursor).toBe(0);
    expect(target()).toBeNull();

    await back(1);
    expect(getTrailSnapshot().state.cursor).toBe(1);
    expect(target()).toBe('/start');

    await back(1);
    expect(getTrailSnapshot().state.cursor).toBe(2);
    expect(target()).toBe('/a?tab=journal');
  });

  it('служебный экран занимает запись, но пропускается как цель', async () => {
    window.history.pushState({ __NA: true }, '', '/login?next=%2Fa');
    expect(getTrailSnapshot().state).toEqual({
      places: ['/start', null],
      cursor: 1,
    });
    // На самом служебном экране стрелки нет.
    expect(target()).toBeNull();

    window.history.pushState({ __NA: true }, '', '/archive');
    expect(getTrailSnapshot().state).toEqual({
      places: ['/start', null, '/archive'],
      cursor: 2,
    });
    // Переход на /archive пропускает /login и ведёт к /start.
    expect(target()).toBe('/start');

    await back();
    expect(getTrailSnapshot().state.cursor).toBe(1);
    expect(target()).toBeNull();

    await back();
    expect(getTrailSnapshot().state.cursor).toBe(0);
    expect(target()).toBeNull();
  });

  it('ошибка/404 инвалидируется и не становится целью', async () => {
    window.history.pushState({ __NA: true }, '', '/character/x');
    window.history.pushState({ __NA: true }, '', '/broken');
    invalidateCurrentPlace();
    expect(getTrailSnapshot().state).toEqual({
      places: ['/start', '/character/x', null],
      cursor: 2,
    });

    window.history.pushState({ __NA: true }, '', '/about');
    expect(target()).toBe('/character/x');

    // Browser Back на инвалидированную запись: она снова помечается страницей
    // ошибки (в тесте инвалидируем вручную), цель — тот же /character/x.
    await back();
    expect(window.location.pathname).toBe('/broken');
    expect(target()).toBe('/character/x');
    invalidateCurrentPlace();
    expect(getTrailSnapshot().state.places[2]).toBeNull();
  });

  it('вкладка стола восстанавливается после возврата с листа', async () => {
    window.history.pushState({ __NA: true }, '', '/tables/p_1?tab=characters');
    window.history.pushState(
      { __NA: true },
      '',
      '/tables/p_1/character/m_1/c_1',
    );

    // «Back to table» в ошибке/недоступности: путь без query находит
    // предыдущее место с тем же pathname и возвращает вкладку.
    const snapshot = getTrailSnapshot();
    expect(
      findPreviousIndex(snapshot.state, '/tables/p_1', window.location.origin),
    ).toBe(1);
    expect(target()).toBe('/tables/p_1?tab=characters');

    await back();
    expect(window.location.pathname).toBe('/tables/p_1');
    expect(window.location.search).toBe('?tab=characters');
    expect(getTrailSnapshot().state.cursor).toBe(1);
    expect(getTrailSnapshot().currentHref).toBe('/tables/p_1?tab=characters');
  });

  it('архивная вкладка не устаревает: replace обновляет текущее место', async () => {
    window.history.pushState({ __NA: true }, '', '/archive?tab=trash');
    // Пользователь переключился на «Персонажи» (replaceState, как в архиве).
    window.history.replaceState(window.history.state, '', '/archive');
    window.history.pushState({ __NA: true }, '', '/about');

    expect(getTrailSnapshot().state).toEqual({
      places: ['/start', '/archive', '/about'],
      cursor: 2,
    });
    expect(target()).toBe('/archive');

    await back();
    expect(window.location.pathname).toBe('/archive');
    expect(window.location.search).toBe('');
  });

  it('холодный вход с tab: replace обновляет запись и остаётся целью', async () => {
    window.history.replaceState(null, '', '/archive?tab=trash');
    expect(getTrailSnapshot().state).toEqual({
      places: ['/archive?tab=trash'],
      cursor: 0,
    });
    window.history.replaceState(window.history.state, '', '/archive');
    window.history.pushState({ __NA: true }, '', '/about');
    expect(target()).toBe('/archive');
  });

  it('сброс (вход/выход) очищает историю приложения, но не ломает следующие переходы', async () => {
    window.history.pushState({ __NA: true }, '', '/a');
    resetNavigationTrail();
    expect(getTrailSnapshot().state).toEqual({ places: [], cursor: -1 });
    expect(target()).toBeNull();

    window.history.pushState({ __NA: true }, '', '/b');
    expect(getTrailSnapshot().state).toEqual({
      places: ['/b'],
      cursor: 0,
    });
    expect(target()).toBeNull();

    // Browser Back на запись до сброса: безопасный fallback, без чужой цели.
    await back();
    expect(window.location.pathname).toBe('/a');
    expect(getTrailSnapshot().state).toEqual({
      places: ['/a'],
      cursor: 0,
    });
    expect(target()).toBeNull();
  });

  it('холодный вход после перезагрузки восстанавливается по dcsIdx', () => {
    window.history.pushState({ __NA: true }, '', '/a');
    window.history.pushState({ __NA: true }, '', '/b');
    cleanup?.();
    cleanup = null;

    // Имитация F5: модуль уже загружен, состояние читается из storage и
    // history.state; переустановка обёрток не должна менять курсор.
    cleanup = installNavigationHistorySync();
    expect(getTrailSnapshot().currentHref).toBe('/b');
    expect(getTrailSnapshot().state).toEqual({
      places: ['/start', '/a', '/b'],
      cursor: 2,
    });
    expect(target()).toBe('/a');
  });

  it('link-like вызов pushState сохраняет неизвестные поля состояния', () => {
    window.history.pushState(
      { __NA: true, dcsScenes: { depth: 1 }, foreign: 'x' },
      '',
      '/tables/p_1?tab=scenes&chapter=ch_1',
    );
    expect(window.history.state).toMatchObject({
      __NA: true,
      dcsScenes: { depth: 1 },
      foreign: 'x',
      [INDEX_KEY]: 1,
    });
    expect(target()).toBe('/start');
  });
});
