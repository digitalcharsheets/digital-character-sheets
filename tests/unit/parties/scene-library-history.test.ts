import { describe, expect, it } from 'vitest';

import {
  createSceneScrollMemory,
  pushSceneLibraryMarker,
  readSceneLibraryMarker,
  repairSceneLibraryHistory,
  replaceSceneLibraryMarker,
  resolveSceneLibraryScroll,
  sceneEditorFromViewerPlan,
  sceneHistoryScrollKey,
  sceneHistoryUrlKey,
  sceneLibraryRole,
  sceneOverlayClosePlan,
  withSceneLibraryMarker,
  type SceneLibraryMarker,
} from '@/components/parties/scene-library-history';
import type { SceneLibraryUrlState } from '@/components/parties/scene-library-url';

/**
 * Контракт истории и скролла «Сцен»: метка `dcsScenes` переживает spread
 * полей Next.js, глубина отличает наш возврат от deep link, база ведёт
 * редактор из просмотра на страницу под оверлеем, скролл — по «URL + глубина»,
 * а repair возвращает метку, если роутер Next переписал history.state.
 */

const BASE = '/tables/p_0000000000?tab=scenes';
const CHAPTER = 'ch_0123456789';
const LOCATION = 'loc_0123456789';
const SCENE = 'sc_0123456789';

const urlState = (
  overrides: Partial<SceneLibraryUrlState> = {},
): SceneLibraryUrlState => ({
  chapterId: CHAPTER,
  locationId: null,
  locationView: false,
  sceneViewId: null,
  ...overrides,
});

const marker = (
  overrides: Partial<SceneLibraryMarker> = {},
): SceneLibraryMarker => ({
  v: 1,
  role: 'library',
  depth: 0,
  base: 0,
  scrollTop: 0,
  ...overrides,
});

const NEXT_STATE = {
  __NA: true,
  __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['', { children: [] }], search: '' },
  custom: 'keep-me',
};

describe('readSceneLibraryMarker / withSceneLibraryMarker', () => {
  it('читает валидную метку страницы, оверлея и deep-link-оверлея', () => {
    const page = marker({
      role: 'overview',
      depth: 2,
      base: 2,
      scrollTop: 120,
    });
    expect(
      readSceneLibraryMarker(withSceneLibraryMarker(NEXT_STATE, page)),
    ).toEqual(page);
    const overlay = marker({
      role: 'locationView',
      depth: 1,
      base: 0,
      scrollTop: 44.5,
    });
    expect(readSceneLibraryMarker({ dcsScenes: overlay })).toEqual(overlay);
    const deep = marker({ role: 'sceneView', depth: 0, base: null });
    expect(readSceneLibraryMarker({ dcsScenes: deep })).toEqual(deep);
  });

  it('нет/не объект/чужая метка и битые поля дают null', () => {
    for (const garbage of [null, 'nope', [], {}, { dcsScenes: null }]) {
      expect(readSceneLibraryMarker(garbage)).toBeNull();
    }
    const invalid: Array<Record<string, unknown>> = [
      { ...marker(), v: 2 },
      { ...marker(), role: 'editor' },
      { ...marker(), depth: -1 },
      { ...marker(), depth: 1.5 },
      { ...marker(), scrollTop: -1 },
      { ...marker(), scrollTop: Number.NaN },
      { ...marker(), base: 1 },
      { ...marker({ role: 'overview', depth: 1 }), base: 0 },
      { ...marker({ role: 'locationView', depth: 1 }), base: 2 },
      { ...marker({ role: 'sceneView', depth: 0 }), base: 1 },
    ];
    for (const raw of invalid) {
      expect(
        readSceneLibraryMarker({ dcsScenes: raw }),
        JSON.stringify(raw),
      ).toBeNull();
    }
  });

  it('не трогает чужие поля и не мутирует вход; старая метка заменяется', () => {
    const input = { ...NEXT_STATE };
    const written = withSceneLibraryMarker(input, marker({ scrollTop: 9 }));
    expect(written).toEqual({
      ...NEXT_STATE,
      dcsScenes: marker({ scrollTop: 9 }),
    });
    expect(input).toEqual(NEXT_STATE);
    const twice = withSceneLibraryMarker(
      written,
      marker({ role: 'overview', depth: 1, base: 1 }),
    );
    expect(readSceneLibraryMarker(twice)).toEqual(
      marker({ role: 'overview', depth: 1, base: 1 }),
    );
    expect(
      readSceneLibraryMarker(withSceneLibraryMarker(null, marker())),
    ).toEqual(marker());
    expect(withSceneLibraryMarker('bad', marker())).toEqual({
      dcsScenes: marker(),
    });
  });
});

describe('sceneLibraryRole', () => {
  it('верхний слой важнее нижнего: сцена → просмотр локации → обзор → библиотека', () => {
    expect(sceneLibraryRole(urlState())).toBe('library');
    expect(sceneLibraryRole(urlState({ locationId: LOCATION }))).toBe(
      'overview',
    );
    expect(
      sceneLibraryRole(urlState({ locationId: LOCATION, locationView: true })),
    ).toBe('locationView');
    expect(
      sceneLibraryRole(
        urlState({
          locationId: LOCATION,
          locationView: true,
          sceneViewId: SCENE,
        }),
      ),
    ).toBe('sceneView');
    expect(sceneLibraryRole(urlState({ sceneViewId: SCENE }))).toBe(
      'sceneView',
    );
    expect(
      sceneLibraryRole(urlState({ locationId: LOCATION, sceneViewId: SCENE })),
    ).toBe('sceneView');
  });
});

describe('pushSceneLibraryMarker / replaceSceneLibraryMarker', () => {
  it('push: страница — сама себе база, оверлей ложится на страницу или наследует её базу', () => {
    expect(
      pushSceneLibraryMarker(null, { role: 'library', scrollTop: 0 }),
    ).toEqual(marker({ depth: 1, base: 1 }));
    expect(
      pushSceneLibraryMarker(null, { role: 'locationView', scrollTop: 40 }),
    ).toEqual(
      marker({ role: 'locationView', depth: 1, base: null, scrollTop: 40 }),
    );
    expect(
      pushSceneLibraryMarker(marker(), { role: 'overview', scrollTop: 0 }),
    ).toEqual(marker({ role: 'overview', depth: 1, base: 1 }));
    expect(
      pushSceneLibraryMarker(marker(), { role: 'sceneView', scrollTop: 500 }),
    ).toEqual(marker({ role: 'sceneView', depth: 1, base: 0, scrollTop: 500 }));
    const locationView = marker({
      role: 'locationView',
      depth: 1,
      base: 0,
      scrollTop: 500,
    });
    expect(
      pushSceneLibraryMarker(locationView, {
        role: 'sceneView',
        scrollTop: 500,
      }),
    ).toEqual(marker({ role: 'sceneView', depth: 2, base: 0, scrollTop: 500 }));
  });

  it('replace сохраняет глубину и пересчитывает базу под новый слой', () => {
    const viewer = marker({
      role: 'locationView',
      depth: 1,
      base: 0,
      scrollTop: 500,
    });
    expect(
      replaceSceneLibraryMarker(viewer, { role: 'overview', scrollTop: 0 }),
    ).toEqual(marker({ role: 'overview', depth: 1, base: 1 }));
    expect(
      replaceSceneLibraryMarker(
        marker({ role: 'locationView', depth: 0, base: null }),
        { role: 'library', scrollTop: 0 },
      ),
    ).toEqual(marker({ role: 'library', depth: 0, base: 0 }));
    expect(
      replaceSceneLibraryMarker(viewer, {
        role: 'locationView',
        scrollTop: 120,
      }),
    ).toEqual({ ...viewer, scrollTop: 120 });
  });
});

describe('планы закрытия и перехода в редактор', () => {
  it('закрытие обзора/просмотра: back при depth > 0, replace у deep link', () => {
    expect(sceneOverlayClosePlan(null)).toEqual({ kind: 'replace' });
    expect(sceneOverlayClosePlan(marker({ depth: 0 }))).toEqual({
      kind: 'replace',
    });
    expect(
      sceneOverlayClosePlan(
        marker({ role: 'locationView', depth: 1, base: null }),
      ),
    ).toEqual({ kind: 'back', steps: 1 });
    expect(
      sceneOverlayClosePlan(marker({ role: 'overview', depth: 2, base: 2 })),
    ).toEqual({ kind: 'back', steps: 1 });
    expect(
      sceneOverlayClosePlan(marker({ role: 'sceneView', depth: 1, base: 0 })),
    ).toEqual({ kind: 'back', steps: 1 });
  });

  it('редактор из просмотра: возврат к странице под оверлеями, deep link — replace', () => {
    expect(
      sceneEditorFromViewerPlan(
        marker({ role: 'sceneView', depth: 1, base: 0 }),
      ),
    ).toEqual({ kind: 'back', steps: 1 });
    expect(
      sceneEditorFromViewerPlan(
        marker({ role: 'sceneView', depth: 2, base: 0 }),
      ),
    ).toEqual({ kind: 'back', steps: 2 });
    expect(
      sceneEditorFromViewerPlan(
        marker({ role: 'sceneView', depth: 2, base: 1 }),
      ),
    ).toEqual({ kind: 'back', steps: 1 });
    expect(
      sceneEditorFromViewerPlan(
        marker({ role: 'sceneView', depth: 0, base: null }),
      ),
    ).toEqual({ kind: 'replace' });
    expect(
      sceneEditorFromViewerPlan(
        marker({ role: 'sceneView', depth: 1, base: null }),
      ),
    ).toEqual({ kind: 'replace' });
    expect(sceneEditorFromViewerPlan(null)).toEqual({ kind: 'replace' });
  });
});

describe('ключи URL и скролл', () => {
  it('ключ URL отбрасывает origin, хранит путь/query/hash; ключ скролла — ещё и глубину', () => {
    expect(sceneHistoryUrlKey(`https://dcs.test${BASE}#map`)).toBe(
      `${BASE}#map`,
    );
    expect(sceneHistoryUrlKey(`${BASE}&chapter=${CHAPTER}`)).toBe(
      `${BASE}&chapter=${CHAPTER}`,
    );
    expect(sceneHistoryScrollKey(BASE, 0)).toBe(`${BASE}::d0`);
    expect(sceneHistoryScrollKey(BASE, 2)).toBe(`${BASE}::d2`);
  });

  it('выбор скролла: память важнее метки, метка чужой глубины игнорируется', () => {
    const href = `${BASE}&chapter=${CHAPTER}`;
    const memory = createSceneScrollMemory();
    expect(memory.get('a')).toBeUndefined();
    memory.set(sceneHistoryScrollKey(href, 1), 300);
    const pick = (
      depth: number,
      m: SceneLibraryMarker | null,
      mem = memory,
      fallback?: number,
    ) =>
      resolveSceneLibraryScroll({
        memory: mem,
        href,
        depth,
        marker: m,
        fallback,
      });
    expect(pick(1, marker({ depth: 1, scrollTop: 120 }))).toBe(300);
    expect(
      pick(1, marker({ depth: 1, scrollTop: 120 }), createSceneScrollMemory()),
    ).toBe(120);
    expect(
      pick(2, marker({ depth: 1, scrollTop: 120 }), createSceneScrollMemory()),
    ).toBe(0);
    expect(pick(2, null, createSceneScrollMemory(), 7)).toBe(7);
  });

  it('сценарий навигации: возврат восстанавливает позицию, новая глубина — с верха', () => {
    const memory = createSceneScrollMemory();
    const libraryHref = `${BASE}&chapter=${CHAPTER}`;
    const overviewHref = `${libraryHref}&location=${LOCATION}`;
    memory.set(sceneHistoryScrollKey(libraryHref, 0), 480);
    memory.set(sceneHistoryScrollKey(overviewHref, 1), 0);
    const library = marker({ depth: 0, scrollTop: 480 });
    const overview = marker({
      role: 'overview',
      depth: 1,
      base: 1,
      scrollTop: 0,
    });
    expect(
      resolveSceneLibraryScroll({
        memory,
        href: libraryHref,
        depth: 0,
        marker: library,
      }),
    ).toBe(480);
    expect(
      resolveSceneLibraryScroll({
        memory,
        href: libraryHref,
        depth: 2,
        marker: null,
      }),
    ).toBe(0);
    memory.set(sceneHistoryScrollKey(overviewHref, 1), 210);
    expect(
      resolveSceneLibraryScroll({
        memory,
        href: overviewHref,
        depth: 1,
        marker: overview,
      }),
    ).toBe(210);
  });
});

describe('repairSceneLibraryHistory и разрешение адреса', () => {
  it('возвращает метку после того, как Next затёр history.state, и чинит адрес', () => {
    const href = `${BASE}&chapter=${CHAPTER}&location=${LOCATION}&foo=bar`;
    const search = `?tab=scenes&chapter=${CHAPTER}&location=${LOCATION}&foo=bar`;
    const current = marker({
      role: 'overview',
      depth: 2,
      base: 2,
      scrollTop: 40,
    });
    expect(
      repairSceneLibraryHistory({
        href,
        search,
        state: { ...NEXT_STATE, dcsScenes: current },
        marker: current,
        scrollTop: 40,
      }),
    ).toBeNull();
    const fixed = repairSceneLibraryHistory({
      href,
      search,
      state: { __NA: true },
      marker: current,
      scrollTop: 55,
    });
    expect(fixed?.href).toBe(href);
    expect(fixed?.marker).toEqual({ ...current, scrollTop: 55 });
    expect(fixed?.state).toMatchObject({
      __NA: true,
      dcsScenes: { role: 'overview', depth: 2, base: 2, scrollTop: 55 },
    });
    const library = marker({ depth: 1, base: 1 });
    const broken = repairSceneLibraryHistory({
      href: `${BASE}&chapter=bad`,
      search: '?tab=scenes&chapter=bad',
      state: {},
      marker: library,
      scrollTop: 0,
    });
    expect(broken?.href).toBe(BASE);
    expect(broken?.marker).toEqual(library);
    expect(
      repairSceneLibraryHistory({
        href: '/tables/p_0000000000?tab=journal',
        search: '?tab=journal',
        state: {},
        marker: null,
        scrollTop: 0,
      }),
    ).toBeNull();
  });
});
