'use client';

import {
  fetchSceneList,
  type SceneListData,
} from '@/components/scene/scene-client';
import { sceneSummaryFromRecord } from '@/components/scene/scene-list-update';
import type { TranslationKey } from '@/lib/i18n';
import {
  findFreePlacement,
  type LayoutScene,
  type PartyChapterRecord,
  type PartyLocationRecord,
  type PlacementPoint,
} from '@/lib/parties/shared';
import {
  DEFAULT_GRID,
  SCENE_LIMITS,
  sceneIfMatch,
  type SceneBackground,
  type SceneGrid,
  type SceneGridPreset,
  type SceneInitiative,
  type ScenePortal,
  type ScenePrimitive,
  type SceneRecord,
  type SceneTexture,
  type SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: LAYOUT CLIENT ──────────────────────────────────────────────
 * Клиентский слой глав, локаций и расстановки: URL, `If-Match` по
 * `scenesRev` и один конверт ошибок. Компоненты библиотеки и обзора не
 * собирают запросы сами, а серверные причины (`rev_mismatch`,
 * `layout_conflict` с кодом) превращаются в понятные ключи словаря здесь, а
 * не в каждом обработчике.
 *
 * Модуль живёт в `components/parties`, а не в `components/scene`: раскладка —
 * знание системы столов, и обратное направление зависимости запрещено
 * границами систем.
 */

/** Ошибка layout-мутации с машинной причиной и кодом конфликта. */
export class LayoutRequestError extends Error {
  readonly status: number;
  readonly reason: string;
  readonly code?: string;
  readonly scenesRev?: number;
  /** Сцена, которая мешает поставить перемещаемую (локальная проверка). */
  readonly blockerSceneId?: string;
  /** Клетка, в которую не удалось поставить сцену. */
  readonly position?: PlacementPoint;
  /** Сцена, которой касается конфликт холста/портала. */
  readonly sceneId?: string;
  /** Локация, которой касается конфликт холста/портала. */
  readonly locationId?: string;

  constructor(
    status: number,
    reason: string,
    message: string,
    extra: {
      code?: string;
      scenesRev?: number;
      blockerSceneId?: string;
      position?: PlacementPoint;
      sceneId?: string;
      locationId?: string;
    } = {},
  ) {
    super(message);
    this.name = 'LayoutRequestError';
    this.status = status;
    this.reason = reason;
    this.code = extra.code;
    this.scenesRev = extra.scenesRev;
    this.blockerSceneId = extra.blockerSceneId;
    this.position = extra.position;
    this.sceneId = extra.sceneId;
    this.locationId = extra.locationId;
  }
}

/** Куда поставить сцену; совпадает с телом `PUT /scenes/{id}/placement`. */
export type LayoutTarget =
  | { kind: 'chapter'; chapterId: string }
  | { kind: 'location'; locationId: string; x: number; y: number }
  | { kind: 'none' };

/** Готовая для показа ошибка раскладки: ключ словаря и подстановки. */
export interface LayoutNotice {
  key: TranslationKey;
  vars?: Record<string, string | number>;
}

export interface LocationCreateInput {
  chapterId: string;
  name: string;
  grid: PartyLocationRecord['grid'];
  background: SceneBackground;
  /** Холст локации (48×32 или 72×48 в UI); без него сервер берёт дефолт. */
  cols?: number;
  rows?: number;
  /** party v5: локация открыта игрокам (композитная карта без токенов). */
  visibleToPlayers?: boolean;
}

export interface LocationUpdateInput {
  name?: string;
  grid?: PartyLocationRecord['grid'];
  background?: SceneBackground;
  cols?: number;
  rows?: number;
  visibleToPlayers?: boolean;
  applyToScenes?: boolean;
}

export interface SceneCreateInput {
  name: string;
  grid?: SceneGrid;
  background?: SceneBackground;
  /** Фактура новой сцены (пресет/шаблон); без поля сервер ставит `off`. */
  texture?: SceneTexture;
}

/**
 * Содержимое новой/скопированной сцены для `PATCH`: шаблон или дубликат
 * создаются двумя шагами (`POST` с настройками → `PATCH` с фигурами и
 * токенами), потому что `POST /scenes` принимает только имя/сетку/фон/
 * фактуру. Порталы сюда не входят: дубликат их не переносит, а шаблон их не
 * хранит.
 */
export interface SceneContentPatch {
  primitives?: ScenePrimitive[];
  tokens?: SceneToken[];
  initiative?: SceneInitiative;
  visibleToPlayers?: boolean;
}

// ─── ЗАПРОСЫ ──────────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readError(response: Response): Promise<LayoutRequestError> {
  let body: Record<string, unknown> | null = null;
  try {
    const raw: unknown = await response.json();
    if (isRecord(raw)) body = raw;
  } catch {
    body = null;
  }
  const reason =
    typeof body?.reason === 'string' ? body.reason : `http_${response.status}`;
  const message =
    typeof body?.error === 'string'
      ? body.error
      : `Layout request failed (${response.status}).`;
  return new LayoutRequestError(response.status, reason, message, {
    ...(typeof body?.code === 'string' ? { code: body.code } : {}),
    ...(typeof body?.scenesRev === 'number'
      ? { scenesRev: body.scenesRev }
      : {}),
    ...(typeof body?.sceneId === 'string' ? { sceneId: body.sceneId } : {}),
    ...(typeof body?.locationId === 'string'
      ? { locationId: body.locationId }
      : {}),
  });
}

async function send<T>(
  url: string,
  init: RequestInit,
  ifMatch?: number,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (ifMatch !== undefined) headers.set('If-Match', sceneIfMatch(ifMatch));
  const response = await fetch(url, {
    cache: 'no-store',
    ...init,
    headers,
  });
  if (!response.ok) throw await readError(response);
  return (await response.json()) as T;
}

function layoutUrl(partyId: string, suffix: string): string {
  return `/api/parties/${partyId}${suffix}`;
}

// ─── ГЛАВЫ ────────────────────────────────────────────────────────────────

export function createChapterRequest(
  partyId: string,
  scenesRev: number,
  name: string,
): Promise<{ chapter: PartyChapterRecord; scenesRev: number }> {
  return send(
    layoutUrl(partyId, '/chapters'),
    { method: 'POST', body: JSON.stringify({ name }) },
    scenesRev,
  );
}

export function renameChapterRequest(
  partyId: string,
  scenesRev: number,
  chapterId: string,
  name: string,
): Promise<{ chapter: PartyChapterRecord; scenesRev: number }> {
  return send(
    layoutUrl(partyId, `/chapters/${encodeURIComponent(chapterId)}`),
    { method: 'PATCH', body: JSON.stringify({ name }) },
    scenesRev,
  );
}

export function deleteChapterRequest(
  partyId: string,
  scenesRev: number,
  chapterId: string,
): Promise<{ scenesRev: number }> {
  return send(
    layoutUrl(partyId, `/chapters/${encodeURIComponent(chapterId)}`),
    { method: 'DELETE' },
    scenesRev,
  );
}

export function reorderChaptersRequest(
  partyId: string,
  scenesRev: number,
  ids: string[],
): Promise<{ chapters: PartyChapterRecord[]; scenesRev: number }> {
  return send(
    layoutUrl(partyId, '/chapters/order'),
    { method: 'PUT', body: JSON.stringify({ ids }) },
    scenesRev,
  );
}

// ─── ЛОКАЦИИ ──────────────────────────────────────────────────────────────

export function createLocationRequest(
  partyId: string,
  scenesRev: number,
  input: LocationCreateInput,
): Promise<{ location: PartyLocationRecord; scenesRev: number }> {
  return send(
    layoutUrl(partyId, '/locations'),
    { method: 'POST', body: JSON.stringify(input) },
    scenesRev,
  );
}

export function updateLocationRequest(
  partyId: string,
  scenesRev: number,
  locationId: string,
  input: LocationUpdateInput,
): Promise<{
  location: PartyLocationRecord;
  scenes?: SceneRecord[];
  scenesRev: number;
}> {
  return send(
    layoutUrl(partyId, `/locations/${encodeURIComponent(locationId)}`),
    { method: 'PATCH', body: JSON.stringify(input) },
    scenesRev,
  );
}

export function deleteLocationRequest(
  partyId: string,
  scenesRev: number,
  locationId: string,
): Promise<{ scenesRev: number; detachedSceneIds: string[] }> {
  return send(
    layoutUrl(partyId, `/locations/${encodeURIComponent(locationId)}`),
    { method: 'DELETE' },
    scenesRev,
  );
}

export function reorderLocationsRequest(
  partyId: string,
  scenesRev: number,
  ids: string[],
): Promise<{ locations: PartyLocationRecord[]; scenesRev: number }> {
  return send(
    layoutUrl(partyId, '/locations/order'),
    { method: 'PUT', body: JSON.stringify({ ids }) },
    scenesRev,
  );
}

// ─── СЦЕНЫ: СОЗДАНИЕ, РОДИТЕЛЬ, ВНЕШНИЙ ВИД ───────────────────────────────

export async function createSceneForLayoutRequest(
  partyId: string,
  input: SceneCreateInput,
): Promise<SceneRecord> {
  const body = await send<{ scene?: SceneRecord }>(
    layoutUrl(partyId, '/scenes'),
    { method: 'POST', body: JSON.stringify(input) },
  );
  if (!body.scene) {
    throw new LayoutRequestError(
      500,
      'invalid_response',
      'Scene creation returned no scene.',
    );
  }
  return body.scene;
}

/**
 * Один `PATCH` сцены с `If-Match` по ревизии: общий транспорт для содержимого,
 * сетки/фона и переходов. Ответ без сцены — ошибка сервера, а не пустой объект.
 */
async function patchSceneRequest(
  partyId: string,
  sceneId: string,
  sceneRev: number,
  patch: object,
): Promise<SceneRecord> {
  const body = await send<{ scene?: SceneRecord }>(
    layoutUrl(partyId, `/scenes/${encodeURIComponent(sceneId)}`),
    { method: 'PATCH', body: JSON.stringify(patch) },
    sceneRev,
  );
  if (!body.scene) {
    throw new LayoutRequestError(
      500,
      'invalid_response',
      'Scene update returned no scene.',
    );
  }
  return body.scene;
}

/**
 * Записать содержимое только что созданной сцены (фигуры, токены, инициативу)
 * с `If-Match` по её ревизии. Возвращает сохранённую сцену.
 */
export function patchSceneContentRequest(
  partyId: string,
  sceneId: string,
  sceneRev: number,
  patch: SceneContentPatch,
): Promise<SceneRecord> {
  return patchSceneRequest(partyId, sceneId, sceneRev, patch);
}

export function placeSceneRequest(
  partyId: string,
  scenesRev: number,
  sceneId: string,
  target: LayoutTarget,
): Promise<{ scene: SceneRecord; scenesRev: number }> {
  return send(
    layoutUrl(partyId, `/scenes/${encodeURIComponent(sceneId)}/placement`),
    { method: 'PUT', body: JSON.stringify(target) },
    scenesRev,
  );
}

/**
 * Правка только сетки/фона сцены (без фигур и токенов) для явного
 * преобразования под локацию. Auto-fit в локации может сдвинуть `scenesRev`,
 * поэтому вызывающий перечитывает список до расстановки.
 */
export function patchSceneAppearanceRequest(
  partyId: string,
  sceneId: string,
  sceneRev: number,
  patch: { grid: SceneGrid; background: SceneBackground },
): Promise<SceneRecord> {
  return patchSceneRequest(partyId, sceneId, sceneRev, patch);
}

/**
 * Сохранить переходы сцены из обзора локации: `PATCH` сцены с новым массивом
 * `portals` (пустой массив — явная очистка) и `If-Match` по ревизии сцены.
 * Переходы меняют только `scene.rev`; список нужен ради актуальной сцены.
 */
export function patchScenePortalsRequest(
  partyId: string,
  sceneId: string,
  sceneRev: number,
  portals: ScenePortal[],
): Promise<SceneRecord> {
  return patchSceneRequest(partyId, sceneId, sceneRev, { portals });
}

// ─── ЧИСТЫЕ ПОМОЩНИКИ РАСКЛАДКИ ───────────────────────────────────────────

/** Прямоугольник сцены в клетках локации: левый верхний угол и размеры. */
export interface PlacementRect {
  x: number;
  y: number;
  cols: number;
  rows: number;
}

/** Пересечение прямоугольников: сцены вплотную (край к краю) не пересекаются. */
export function rectsOverlap(a: PlacementRect, b: PlacementRect): boolean {
  return (
    a.x < b.x + b.cols &&
    b.x < a.x + a.cols &&
    a.y < b.y + b.rows &&
    b.y < a.y + a.rows
  );
}

/**
 * Найти сцену, которая пересечётся с перемещаемой. `null` — клетка свободна.
 * Проверка нужна до запроса: сервер откажет тем же кодом, но без имени
 * мешающей сцены, а мастеру важно видеть, кого именно задевает перенос.
 */
export function findPlacementOverlap(
  placements: readonly { sceneId: string; x: number; y: number }[],
  sceneById: ReadonlyMap<string, { grid: Pick<SceneGrid, 'cols' | 'rows'> }>,
  moving: { sceneId: string; x: number; y: number; cols: number; rows: number },
): string | null {
  for (const placement of placements) {
    if (placement.sceneId === moving.sceneId) continue;
    const scene = sceneById.get(placement.sceneId);
    if (!scene) continue;
    if (
      rectsOverlap(
        { x: moving.x, y: moving.y, cols: moving.cols, rows: moving.rows },
        {
          x: placement.x,
          y: placement.y,
          cols: scene.grid.cols,
          rows: scene.grid.rows,
        },
      )
    ) {
      return placement.sceneId;
    }
  }
  return null;
}

/** Сцены списка в форме, которую ждёт `findFreePlacement`/валидатор. */
export function layoutScenesOf(list: SceneListData): LayoutScene[] {
  return list.scenes.map((scene) => {
    const entry: LayoutScene = {
      id: scene.id,
      grid: scene.grid,
      background: scene.background,
    };
    if (scene.chapterId !== undefined) entry.chapterId = scene.chapterId;
    if (scene.locationId !== undefined) entry.locationId = scene.locationId;
    return entry;
  });
}

/**
 * Свободная позиция для сцены заданного размера в локации; `null` — нет
 * места. Область поиска — фиксированный холст локации: сцена не может выйти
 * за `cols`/`rows`, даже если рядом есть пустое место в bbox.
 */
export function freePlacementFor(
  list: SceneListData,
  locationId: string,
  size: Pick<SceneGrid, 'cols' | 'rows'>,
): PlacementPoint | null {
  const location = list.locations.find((item) => item.id === locationId);
  if (!location) return null;
  return findFreePlacement(location, layoutScenesOf(list), size, {
    cols: location.cols,
    rows: location.rows,
  });
}

/** Совпадают ли сетка и фон сцены с параметрами локации. */
export interface LocationCompatibility {
  gridOk: boolean;
  backgroundOk: boolean;
  compatible: boolean;
}

export function sceneLocationCompatibility(
  scene: {
    grid: Pick<SceneGrid, 'unit' | 'size'>;
    background: SceneBackground;
  },
  location: {
    grid: Pick<SceneGrid, 'unit' | 'size'>;
    background: SceneBackground;
  },
): LocationCompatibility {
  const gridOk =
    scene.grid.unit === location.grid.unit &&
    scene.grid.size === location.grid.size;
  const backgroundOk = scene.background === location.background;
  return { gridOk, backgroundOk, compatible: gridOk && backgroundOk };
}

/**
 * Переставить подмножество внутри общего порядка, не двигая остальные
 * элементы. Сервер принимает порядок глав/локаций/сцен только целиком,
 * поэтому перетаскивание карточек одной главы раскладывается по тем местам,
 * которые эти элементы уже занимали.
 */
export function mergeSubsetOrder(
  allIds: readonly string[],
  subsetIds: readonly string[],
  nextSubsetOrder: readonly string[],
): string[] {
  const subset = new Set(subsetIds);
  let cursor = 0;
  return allIds.map((id) =>
    subset.has(id) ? (nextSubsetOrder[cursor++] ?? id) : id,
  );
}

/**
 * Сетка новой сцены в локации: выбранный пресет размера (по умолчанию 24×16),
 * а размер клетки и единица — от локации, чтобы сцена сразу ей подходила.
 */
export function defaultLocationSceneGrid(
  location: Pick<PartyLocationRecord, 'grid'>,
  preset: SceneGridPreset = {
    cols: DEFAULT_GRID.cols,
    rows: DEFAULT_GRID.rows,
  },
): SceneGrid {
  return {
    cols: preset.cols,
    rows: preset.rows,
    unit: location.grid.unit,
    size: location.grid.size,
  };
}

/**
 * Применить ответ расстановки к локальному списку: обновить родителя и
 * счётчики сцены, убрать её из старой локации и поставить в целевую.
 * `scenesRev` берётся из ответа: следующая мутация отправит актуальный
 * `If-Match`.
 */
export function applyPlacementResult(
  list: SceneListData,
  result: { scene: SceneRecord; scenesRev: number },
  target: LayoutTarget,
): SceneListData {
  const saved = result.scene;
  const scenes = list.scenes.map((item) => {
    if (item.id !== saved.id) return item;
    // Сводку сцены после PATCH собирает общий помощник; размещение в
    // локации/главе меняет только родителя и остаётся здесь.
    const {
      chapterId: _chapter,
      locationId: _location,
      ...rest
    } = sceneSummaryFromRecord(item, saved);
    return {
      ...rest,
      ...(target.kind === 'chapter' ? { chapterId: target.chapterId } : {}),
      ...(target.kind === 'location' ? { locationId: target.locationId } : {}),
    };
  });
  const locations = list.locations.map((location) => {
    const hadScene = location.scenes.some(
      (placement) => placement.sceneId === saved.id,
    );
    if (target.kind === 'location' && location.id === target.locationId) {
      return {
        ...location,
        scenes: [
          ...location.scenes.filter(
            (placement) => placement.sceneId !== saved.id,
          ),
          { sceneId: saved.id, x: target.x, y: target.y },
        ],
      };
    }
    if (!hadScene) return location;
    return {
      ...location,
      scenes: location.scenes.filter(
        (placement) => placement.sceneId !== saved.id,
      ),
    };
  });
  return { ...list, scenes, locations, scenesRev: result.scenesRev };
}

/**
 * Оптимистично переставить сцену внутри той же локации: обзор не ждёт
 * ответа сервера, а `scenesRev` догонит его после подтверждения.
 */
export function applyLocalPlacement(
  list: SceneListData,
  sceneId: string,
  locationId: string,
  x: number,
  y: number,
): SceneListData {
  return applyLocalPlacements(list, locationId, [{ sceneId, x, y }]);
}

/**
 * Оптимистично применить несколько переносов сразу (авто-раскладка):
 * промежуточные шаги сервера не должны мелькать в UI, а при ошибке список
 * всё равно перечитывается с сервера.
 */
export function applyLocalPlacements(
  list: SceneListData,
  locationId: string,
  moves: readonly { sceneId: string; x: number; y: number }[],
): SceneListData {
  const target = new Map(moves.map((move) => [move.sceneId, move]));
  return {
    ...list,
    locations: list.locations.map((location) =>
      location.id === locationId
        ? {
            ...location,
            scenes: location.scenes.map((placement) => {
              const next = target.get(placement.sceneId);
              return next ? { ...placement, x: next.x, y: next.y } : placement;
            }),
          }
        : location,
    ),
  };
}

// ─── ОШИБКИ ДЛЯ UI ────────────────────────────────────────────────────────

/** Контекст для сообщения о выходе за холст: размеры холста и имя локации. */
export interface LayoutErrorContext {
  canvas?: { cols: number; rows: number };
  locationName?: string;
}

function conflictNotice(code: string | undefined): LayoutNotice | null {
  switch (code) {
    case 'placement_overlap':
      return { key: 'scenes.layoutErrorOverlap' };
    case 'scene_out_of_canvas':
      return null;
    case 'no_free_space':
      return { key: 'scenes.layoutErrorNoSpace' };
    case 'portal_target_unknown':
      return { key: 'scenes.portalTargetMissing' };
    case 'portal_target_mismatch':
      return { key: 'scenes.portalTargetMismatch' };
    case 'portal_target_self':
      return { key: 'scenes.portalTargetSelf' };
    case 'portal_on_non_location':
      return { key: 'scenes.portalOnNonLocation' };
    case 'grid_mismatch':
      return { key: 'scenes.layoutErrorGrid' };
    case 'background_mismatch':
      return { key: 'scenes.layoutErrorBackground' };
    case 'too_many_scenes_in_location':
      return {
        key: 'scenes.layoutErrorLocationLimit',
        vars: { limit: SCENE_LIMITS.scenesPerLocation },
      };
    case 'too_many_locations':
      return {
        key: 'scenes.layoutErrorLocationsLimit',
        vars: { limit: SCENE_LIMITS.locationsPerParty },
      };
    case 'too_many_chapters':
      return {
        key: 'scenes.layoutErrorChaptersLimit',
        vars: { limit: SCENE_LIMITS.chaptersPerParty },
      };
    case 'invalid_order':
      return { key: 'scenes.layoutErrorRevMismatch' };
    case 'invalid_name':
      return {
        key: 'scenes.layoutErrorName',
        vars: { limit: SCENE_LIMITS.nameChars },
      };
    default:
      return null;
  }
}

/**
 * Ошибка запроса → ключ словаря. Пересечение с известной мешающей сценой
 * получает точный текст с её именем и клеткой; остальные коды — общие
 * формулировки, чтобы мастер понимал, что чинить.
 */
export function layoutErrorNotice(
  error: unknown,
  sceneNames?: ReadonlyMap<string, string>,
  context?: LayoutErrorContext,
): LayoutNotice {
  if (!(error instanceof LayoutRequestError)) {
    return { key: 'scenes.layoutErrorGeneric' };
  }
  if (error.code === 'scene_out_of_canvas') {
    const name = error.sceneId ? (sceneNames?.get(error.sceneId) ?? '') : '';
    if (context?.canvas && name) {
      return {
        key: 'scenes.layoutErrorSceneOutOfCanvas',
        vars: { name, cols: context.canvas.cols, rows: context.canvas.rows },
      };
    }
    return { key: 'scenes.layoutErrorSceneOutOfCanvasGeneric' };
  }
  if (
    error.code === 'placement_overlap' &&
    error.blockerSceneId &&
    error.position
  ) {
    return {
      key: 'scenes.positionOverlap',
      vars: {
        x: error.position.x,
        y: error.position.y,
        name: sceneNames?.get(error.blockerSceneId) ?? '',
      },
    };
  }
  if (error.reason === 'layout_conflict') {
    const notice = conflictNotice(error.code);
    if (notice) return notice;
  }
  switch (error.reason) {
    case 'rev_mismatch':
      return { key: 'scenes.layoutErrorRevMismatch' };
    case 'broken_reference':
      return { key: 'scenes.layoutErrorBroken' };
    case 'chapter_not_empty':
      return { key: 'scenes.layoutErrorChapterNotEmpty' };
    case 'not_found':
      return { key: 'scenes.layoutErrorNotFound' };
    case 'quota_exceeded':
      return {
        key: 'scenes.layoutErrorScenesLimit',
        vars: { limit: SCENE_LIMITS.scenesPerParty },
      };
    case 'invalid_name':
      return {
        key: 'scenes.layoutErrorName',
        vars: { limit: SCENE_LIMITS.nameChars },
      };
    default:
      return { key: 'scenes.layoutErrorGeneric' };
  }
}

/** Ошибка устаревшего списка: после неё нужно перечитать раскладку. */
export function isStaleLayoutError(error: unknown): boolean {
  return (
    error instanceof LayoutRequestError &&
    (error.reason === 'rev_mismatch' ||
      error.reason === 'not_found' ||
      error.reason === 'broken_reference')
  );
}

/** Перечитать список сцен с сервера (используется после устаревших мутаций). */
export function reloadSceneList(partyId: string): Promise<SceneListData> {
  return fetchSceneList(partyId);
}
