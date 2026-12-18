import type { SceneListData } from '@/components/scene/scene-client';

import {
  readSceneLibraryUrl,
  writeSceneLibraryUrl,
  type SceneLibraryUrlState,
} from './scene-library-url';

/**
 * ─── LANDMARK: SCENE LIBRARY HISTORY ──────────────────────────────────────
 * История и скролл вкладки «Сцены». URL остаётся единственным источником
 * навигации (см. `scene-library-url.ts`), а здесь живёт всё, что нужно, чтобы
 * браузерные «назад/вперёд» и F5 восстанавливали не только адрес, но и слой:
 *
 * - метка `dcsScenes` в `history.state` — роль записи, её глубина и скролл
 *   контейнера `main#main-content`; чужие поля (в том числе внутренние поля
 *   Next.js) сохраняются spread'ом и не затираются;
 * - глубина отвечает на вопрос «предыдущая запись — наша?»: пользовательские
 *   переходы кладут новую запись с `depth + 1`, нормализация и замена слоя
 *   сохраняют глубину, поэтому закрытие оверлея умеет отличить `history.back()`
 *   от `replaceState` (deep link);
 * - `base` — глубина страницы (библиотека/обзор), под которой открыт оверлей;
 *   по ней редактор из просмотра возвращается на страницу, а не на предыдущий
 *   оверлей; `null` — оверлей открыт по deep link, под ним нашей записи нет;
 * - скролл хранится и в `history.state` (переживает F5), и в памяти вкладки по
 *   ключу «канонический URL + глубина» (мгновенный возврат без ожидания
 *   записи состояния).
 *
 * Модуль чистый: функции не трогают `window.history` и DOM, поэтому правила
 * push/replace/скролла проверяются unit-тестами, а оркестрация живёт в
 * `use-scene-library-url.ts`. Отдельно здесь — восстановление метки после
 * того, как роутер Next переписал `history.state` (его серверный патч не
 * сохраняет чужие поля): `repairSceneLibraryHistory` по адресу и последней
 * метке возвращает `dcsScenes` и канонический URL.
 */

/** Роль записи истории: страница библиотеки/обзора или оверлей поверх неё. */
export type SceneLibraryRole =
  'library' | 'overview' | 'locationView' | 'sceneView';

/** Метка записи в `history.state`; версия отсекает чужие/устаревшие формы. */
export interface SceneLibraryMarker {
  v: 1;
  role: SceneLibraryRole;
  /** Сколько записей «Сцен» нажато от точки входа; `0` — первая запись. */
  depth: number;
  /**
   * Глубина страницы под оверлеем (`library`/`overview`). У страниц равна
   * `depth`; у оверлея — глубина записи, на которую он ложится; `null` —
   * оверлей открыт deep link'ом без нашей страницы под ним.
   */
  base: number | null;
  /** Позиция `main#main-content` на момент ухода с записи. */
  scrollTop: number;
}

const MARKER_KEY = 'dcsScenes';
const MARKER_VERSION = 1;

/**
 * Решение о переходе по истории: `back` — вернуться на `steps` записей
 * (предыдущая запись наша), `replace` — переписать текущую запись без шага
 * (deep link, прямой вход).
 */
export type SceneHistoryPlan =
  { kind: 'back'; steps: number } | { kind: 'replace' };

/** Память скролла вкладки: ключ → `scrollTop` контейнера. */
export interface SceneScrollMemory {
  get(key: string): number | undefined;
  set(key: string, scrollTop: number): void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isRole = (value: unknown): value is SceneLibraryRole =>
  value === 'library' ||
  value === 'overview' ||
  value === 'locationView' ||
  value === 'sceneView';

const isDepth = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

const isScrollTop = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/**
 * Прочитать метку из `history.state` (или из события `popstate`). Битые и
 * чужие формы (нет версии, неверная роль/глубина/скролл, `base` глубже
 * записи) считаются отсутствием метки: состояние тогда восстанавливается из
 * URL как при прямом входе.
 */
export function readSceneLibraryMarker(
  state: unknown,
): SceneLibraryMarker | null {
  if (!isRecord(state)) return null;
  const raw = state[MARKER_KEY];
  if (!isRecord(raw) || raw.v !== MARKER_VERSION) return null;
  const { role, depth, base, scrollTop } = raw;
  if (!isRole(role) || !isDepth(depth) || !isScrollTop(scrollTop)) return null;
  if (base !== null && !isDepth(base)) return null;
  if (base !== null && base > depth) return null;
  // Страница не может «лежать» глубже себя: у библиотеки/обзора base === depth.
  if ((role === 'library' || role === 'overview') && base !== depth)
    return null;
  return { v: MARKER_VERSION, role, depth, base, scrollTop };
}

/**
 * Записать метку в `history.state`, сохранив все остальные поля (внутренние
 * поля Next.js, пользовательские ключи). Чистая функция: возвращает новый
 * объект состояния и не вызывает `history.replaceState`.
 */
export function withSceneLibraryMarker(
  state: unknown,
  marker: SceneLibraryMarker,
): Record<string, unknown> {
  const current = isRecord(state) ? state : {};
  return { ...current, [MARKER_KEY]: marker };
}

/** Роль слоя, который соответствует состоянию адреса; верхний слой важнее. */
export function sceneLibraryRole(
  state: SceneLibraryUrlState,
): SceneLibraryRole {
  if (state.sceneViewId !== null) return 'sceneView';
  if (state.locationView) return 'locationView';
  if (state.locationId !== null) return 'overview';
  return 'library';
}

/**
 * Глубина страницы, под которой окажется новый слой. Страницы сами себе
 * база; оверлей наследует базу текущей записи, а при открытии с страницы —
 * саму страницу. `null` остаётся у оверлея, открытого deep link'ом: возврата
 * на нашу страницу у него нет.
 */
function baseDepthFor(
  role: SceneLibraryRole,
  depth: number,
  current: SceneLibraryMarker | null,
): number | null {
  if (role === 'library' || role === 'overview') return depth;
  if (current === null) return null;
  if (current.role === 'library' || current.role === 'overview') {
    return current.depth;
  }
  return current.base;
}

/** Метка новой записи истории: пользовательский переход кладёт `depth + 1`. */
export function pushSceneLibraryMarker(
  current: SceneLibraryMarker | null,
  next: { role: SceneLibraryRole; scrollTop: number },
): SceneLibraryMarker {
  const depth = (current?.depth ?? 0) + 1;
  return {
    v: MARKER_VERSION,
    role: next.role,
    depth,
    base: baseDepthFor(next.role, depth, current),
    scrollTop: next.scrollTop,
  };
}

/**
 * Метка для `replaceState`: запись остаётся на месте, поэтому глубина
 * сохраняется. Роль может смениться (обзор вместо просмотра локации,
 * нормализация), тогда база пересчитывается под новый слой.
 */
export function replaceSceneLibraryMarker(
  current: SceneLibraryMarker | null,
  next: { role: SceneLibraryRole; scrollTop: number },
): SceneLibraryMarker {
  const depth = current?.depth ?? 0;
  return {
    v: MARKER_VERSION,
    role: next.role,
    depth,
    base: baseDepthFor(next.role, depth, current),
    scrollTop: next.scrollTop,
  };
}

/**
 * Закрытие обзора/просмотра из UI: если предыдущая запись наша (`depth > 0`),
 * возвращаемся на неё штатным `history.back()`; у deep link предыдущей нашей
 * записи нет — переписываем текущую (`replaceState`), чтобы не уводить из
 * приложения.
 */
export function sceneOverlayClosePlan(
  marker: SceneLibraryMarker | null,
): SceneHistoryPlan {
  if (marker !== null && marker.depth > 0) {
    return { kind: 'back', steps: 1 };
  }
  return { kind: 'replace' };
}

/**
 * Переход из просмотра в редактор. Редактор вне истории, а закрывается
 * «Готово» в библиотеку, поэтому из просмотра возвращаемся сразу на страницу
 * под оверлеями (`base`) — на столько записей назад, сколько оверлеев над
 * ней; у deep link страницы под оверлеем нет — переписываем запись в
 * библиотеку (как и раньше: закрытие редактора не открывает просмотр заново).
 */
export function sceneEditorFromViewerPlan(
  marker: SceneLibraryMarker | null,
): SceneHistoryPlan {
  if (marker !== null && marker.base !== null && marker.depth > marker.base) {
    return { kind: 'back', steps: marker.depth - marker.base };
  }
  return { kind: 'replace' };
}

/**
 * Ключ URL для памяти скролла: путь, query и hash без origin. Хеш входит в
 * ключ, потому что адрес библиотеки его сохраняет и разные якоря — разные
 * позиции; origin не нужен, память живёт в пределах вкладки.
 */
export function sceneHistoryUrlKey(href: string): string {
  const url = new URL(href, 'http://scenes.invalid');
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Ключ памяти скролла: канонический URL плюс глубина записи. Глубина
 * разделяет две записи с одинаковым адресом (например, возврат в ту же главу
 * новым переходом), иначе «назад» восстановил бы чужую позицию.
 */
export function sceneHistoryScrollKey(href: string, depth: number): string {
  return `${sceneHistoryUrlKey(href)}::d${depth}`;
}

/** Создать память скролла вкладки (живёт столько же, сколько хук). */
export function createSceneScrollMemory(): SceneScrollMemory {
  const positions = new Map<string, number>();
  return {
    get: (key) => positions.get(key),
    set: (key, scrollTop) => {
      positions.set(key, scrollTop);
    },
  };
}

/**
 * Выбрать позицию скролла для записи: свежая память вкладки важнее
 * сохранённой в `history.state` (пока браузерный переход не успел записать
 * состояние), затем метка той же глубины, затем `fallback`. Метку чужой
 * глубины не берём: она относится к другой записи с тем же адресом.
 */
export function resolveSceneLibraryScroll({
  memory,
  href,
  depth,
  marker,
  fallback = 0,
}: {
  memory: SceneScrollMemory;
  href: string;
  depth: number;
  marker: SceneLibraryMarker | null;
  fallback?: number;
}): number {
  const remembered = memory.get(sceneHistoryScrollKey(href, depth));
  if (remembered !== undefined) return remembered;
  if (marker !== null && marker.depth === depth) return marker.scrollTop;
  return fallback;
}

/** Ключ состояния слоя для сопоставления «цель → отрисованное». */
export function sceneLibraryStateKey(state: SceneLibraryUrlState): string {
  return `${state.chapterId ?? ''}|${state.locationId ?? ''}|${
    state.locationView ? '1' : ''
  }|${state.sceneViewId ?? ''}`;
}

/**
 * Разрешить адрес против свежего списка: существующая локация задаёт главу и
 * слой, неизвестная отбрасывается; просмотр сцены остаётся только для сцены
 * из списка. Глава без локации берётся из адреса, иначе — текущая (автовыбор
 * первой главы сделает сам контроллер библиотеки).
 */
export function resolveSceneLibraryState(
  target: SceneLibraryUrlState,
  data: SceneListData,
  fallbackChapterId: string | null,
): SceneLibraryUrlState {
  const location = target.locationId
    ? (data.locations.find((item) => item.id === target.locationId) ?? null)
    : null;
  const sceneViewId =
    target.sceneViewId &&
    data.scenes.some((item) => item.id === target.sceneViewId)
      ? target.sceneViewId
      : null;
  if (location) {
    return {
      chapterId: location.chapterId,
      locationId: location.id,
      locationView: target.locationView,
      sceneViewId,
    };
  }
  const chapter = target.chapterId
    ? (data.chapters.find((item) => item.id === target.chapterId) ?? null)
    : null;
  return {
    chapterId: chapter?.id ?? fallbackChapterId,
    locationId: null,
    locationView: false,
    sceneViewId,
  };
}

/**
 * Починить запись истории вкладки «Сцены», если роутер Next переписал
 * `history.state` без нашей метки (серверный патч после RSC-ответа на
 * popstate) или адрес перестал быть каноническим. Возвращает новую метку,
 * канонический href и состояние с сохранёнными чужими полями; `null` — запись
 * уже корректна и трогать её не нужно. Метка восстанавливается из `marker`
 * (последняя известная для этой записи), а не из устаревшего рендера.
 */
export function repairSceneLibraryHistory({
  href,
  search,
  state,
  marker,
  scrollTop,
}: {
  href: string;
  search: string;
  state: unknown;
  marker: SceneLibraryMarker | null;
  scrollTop: number;
}): {
  marker: SceneLibraryMarker;
  href: string;
  state: Record<string, unknown>;
} | null {
  if (new URLSearchParams(search).get('tab') !== 'scenes') return null;
  const urlState = readSceneLibraryUrl(search);
  const role = sceneLibraryRole(urlState);
  const canonicalHref = writeSceneLibraryUrl(href, urlState);
  const existing = readSceneLibraryMarker(state);
  if (existing !== null && existing.role === role && canonicalHref === href) {
    return null;
  }
  const base = marker !== null && marker.role === role ? marker : null;
  const nextMarker: SceneLibraryMarker = base
    ? { ...base, scrollTop }
    : replaceSceneLibraryMarker(marker, { role, scrollTop });
  return {
    marker: nextMarker,
    href: canonicalHref,
    state: withSceneLibraryMarker(state, nextMarker),
  };
}
