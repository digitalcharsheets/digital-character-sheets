/**
 * ─── LANDMARK: PARTY LAYOUT SERVICE CORE ──────────────────────────────────
 * Внутренний слой сервиса раскладки: типы, разбор входа, проверка
 * `validateSceneLayout`, лок стола, компенсация записи сцен и `party.json`,
 * общие хелперы расстановки. Публичные операции — в `layout-service-ops.ts`,
 * наружу модуль отдаётся только через `layout-service.ts`.
 */

import { logFailure } from '@/lib/log';
import {
  asPayload,
  DEFAULT_BACKGROUND,
  DEFAULT_GRID,
  normalizeBackground,
  PartySceneError,
  SCENE_LIMITS,
  text,
  type SceneBackground,
  type SceneRecord,
} from '@/lib/scene';
import { withSheetLock } from '@/lib/storage';
import { isChapterId, isLocationId } from '@/lib/storage/shared';

import {
  validateSceneLayout,
  type LayoutProblem,
  type LayoutProblemCode,
  type LayoutScene,
  type PartyChapterRecord,
  type PartyLocationGrid,
  type PartyLocationRecord,
  type PlacementPoint,
} from './layout';
import { DEFAULT_LOCATION_CANVAS } from './location-canvas';
import type { PartyRecordV1 } from './record';
import { isRecord } from './record-helpers';
import { assertGm, assertWritable, memberIdsOf } from './scenes-policy';
import { readScenes, writeSceneFile } from './scenes-store';
import { readPartyRecord, updateParty } from './store';

/** Общие опции мутаций раскладки. */
export interface LayoutMutationOptions {
  /** `scenesRev` из `If-Match`: не совпал — `409 rev_mismatch`. */
  expectedScenesRev?: number;
  /** Момент записи; в тестах фиксированный. */
  nowMs?: number;
}

export interface ChapterMutationResult {
  chapter: PartyChapterRecord;
  scenesRev: number;
}

export interface ChaptersResult {
  chapters: PartyChapterRecord[];
  scenesRev: number;
}

export interface DeleteChapterResult {
  scenesRev: number;
}

export interface LocationMutationResult {
  location: PartyLocationRecord;
  /**
   * Все сцены локации в порядке расстановки после изменения. Присутствует
   * только при `applyToScenes: true` (включая неизменённые сцены).
   */
  scenes?: SceneRecord[];
  scenesRev: number;
}

export interface LocationsResult {
  locations: PartyLocationRecord[];
  scenesRev: number;
}

export interface DeleteLocationResult {
  scenesRev: number;
  /** Сцены, ставшие одиночными в главе удалённой локации, в порядке расстановки. */
  detachedSceneIds: string[];
}

/** Куда поставить сцену: в главу, в локацию с координатой или без родителя. */
export type PlaceSceneTarget =
  | { kind: 'chapter'; chapterId: string }
  | { kind: 'location'; locationId: string; x: number; y: number }
  | { kind: 'none' };

export interface PlaceSceneResult {
  scene: SceneRecord;
  scenesRev: number;
}

/** Согласованная раскладка: главы и локации по порядку, сцены по `sceneOrder`. */
export interface PartyLayoutView {
  chapters: PartyChapterRecord[];
  locations: PartyLocationRecord[];
  scenes: SceneRecord[];
}

// ─── ОШИБКИ И РАЗБОР ВХОДА ────────────────────────────────────────────────

function invalidPayload(message: string): PartySceneError {
  return new PartySceneError(400, 'invalid_payload', message);
}

export function notFound(
  message: string,
  extra?: Record<string, unknown>,
): PartySceneError {
  return new PartySceneError(404, 'not_found', message, extra);
}

export function invalidId(label: string): PartySceneError {
  return new PartySceneError(400, 'invalid_id', `Invalid ${label} id.`);
}

type LayoutRefs = {
  sceneId?: string;
  chapterId?: string;
  locationId?: string;
  portalId?: string;
  targetSceneId?: string;
};

function layoutExtra(
  code: LayoutProblemCode,
  refs: LayoutRefs,
): Record<string, unknown> {
  const extra: Record<string, unknown> = { code };
  if (refs.sceneId !== undefined) extra.sceneId = refs.sceneId;
  if (refs.chapterId !== undefined) extra.chapterId = refs.chapterId;
  if (refs.locationId !== undefined) extra.locationId = refs.locationId;
  if (refs.portalId !== undefined) extra.portalId = refs.portalId;
  if (refs.targetSceneId !== undefined) {
    extra.targetSceneId = refs.targetSceneId;
  }
  return extra;
}

export function conflict(
  code: LayoutProblemCode,
  message: string,
  refs: LayoutRefs = {},
): PartySceneError {
  return new PartySceneError(
    409,
    'layout_conflict',
    message,
    layoutExtra(code, refs),
  );
}

/**
 * Проблема раскладки → ответ API. Для уже сохранённых данных это
 * `broken_reference`, для конфликта нового изменения — `layout_conflict`;
 * код и ссылки всегда уходят в `extra`, чтобы UI подсветил сущность.
 */
function layoutError(
  problem: LayoutProblem,
  reason: 'layout_conflict' | 'broken_reference',
): PartySceneError {
  const prefix =
    reason === 'broken_reference'
      ? 'Stored party layout is inconsistent'
      : 'Party layout conflict';
  return new PartySceneError(
    409,
    reason,
    `${prefix} (${problem.code}): ${problem.message}`,
    layoutExtra(problem.code, problem),
  );
}

export function brokenReference(problem: LayoutProblem): PartySceneError {
  return layoutError(problem, 'broken_reference');
}

/** Проблема нового изменения (например, портал не в ту сцену) → 409 layout_conflict. */
export function layoutConflict(problem: LayoutProblem): PartySceneError {
  return layoutError(problem, 'layout_conflict');
}

export function parseBody(
  value: unknown,
  label: string,
): Record<string, unknown> {
  if (!isRecord(value)) throw invalidPayload(`${label} must be an object.`);
  return value;
}

export function parseName(
  value: unknown,
  maxChars: number,
  label: string,
): string {
  return asPayload(() => text(value, { required: true, max: maxChars, label }));
}

function parseBackground(value: unknown): SceneBackground {
  return asPayload(() => normalizeBackground(value));
}

export function parseNonNegativeInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw invalidPayload(`${label} must be a non-negative integer.`);
  }
  return value;
}

export function parseIdArg(
  value: unknown,
  guard: (candidate: unknown) => candidate is string,
  label: string,
): string {
  if (!guard(value)) throw invalidId(label);
  return value;
}

/**
 * Сетка локации — только `unit`/`size`: `cols`/`rows` принадлежат сцене и в
 * одной локации могут различаться. Диапазоны берутся из `SCENE_LIMITS`.
 * Холст локации (`cols`/`rows`) приходит на верхнем уровне тела, отдельно от
 * `grid`, — см. `parseLocationCanvasSize`.
 */
function parseLocationGrid(value: unknown): PartyLocationGrid {
  if (!isRecord(value)) throw invalidPayload('grid must be an object.');
  const { unit, size } = value;
  if (unit !== 'ft' && unit !== 'm') {
    throw invalidPayload('grid.unit must be ft or m.');
  }
  if (
    typeof size !== 'number' ||
    !Number.isInteger(size) ||
    size < SCENE_LIMITS.cellSizeMin ||
    size > SCENE_LIMITS.cellSizeMax
  ) {
    throw invalidPayload(
      `grid.size must be an integer ${SCENE_LIMITS.cellSizeMin}…${SCENE_LIMITS.cellSizeMax}.`,
    );
  }
  return { unit, size };
}

/**
 * Сторона холста локации: целое 8…480. `undefined` — поле не прислано
 * (дефолт при создании, сохранение текущего при PATCH); любое другое
 * нечисловое значение — 400, а не молчаливый дефолт.
 */
export function parseLocationCanvasSize(
  value: unknown,
  label: string,
): number | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < SCENE_LIMITS.locationCanvasMin ||
    value > SCENE_LIMITS.locationCanvasMax
  ) {
    throw invalidPayload(
      `${label} must be an integer ${SCENE_LIMITS.locationCanvasMin}…${SCENE_LIMITS.locationCanvasMax}.`,
    );
  }
  return value;
}

export function parsePlaceTarget(value: unknown): PlaceSceneTarget {
  if (!isRecord(value)) throw invalidPayload('target must be an object.');
  if (value.kind === 'none') return { kind: 'none' };
  if (value.kind === 'chapter') {
    if (!isChapterId(value.chapterId)) {
      throw invalidPayload('target.chapterId is invalid.');
    }
    return { kind: 'chapter', chapterId: value.chapterId };
  }
  if (value.kind === 'location') {
    if (!isLocationId(value.locationId)) {
      throw invalidPayload('target.locationId is invalid.');
    }
    return {
      kind: 'location',
      locationId: value.locationId,
      x: parseNonNegativeInteger(value.x, 'target.x'),
      y: parseNonNegativeInteger(value.y, 'target.y'),
    };
  }
  throw invalidPayload('target.kind must be chapter, location or none.');
}

export function parseCreateLocationInput(input: unknown) {
  const body = parseBody(input, 'Location');
  if (!isChapterId(body.chapterId)) {
    throw invalidPayload('chapterId is invalid.');
  }
  const cols = parseLocationCanvasSize(body.cols, 'cols');
  const rows = parseLocationCanvasSize(body.rows, 'rows');
  if (
    body.visibleToPlayers !== undefined &&
    typeof body.visibleToPlayers !== 'boolean'
  ) {
    throw invalidPayload('visibleToPlayers must be a boolean.');
  }
  return {
    chapterId: body.chapterId,
    name: parseName(body.name, SCENE_LIMITS.locationNameChars, 'name'),
    cols: cols ?? DEFAULT_LOCATION_CANVAS.cols,
    rows: rows ?? DEFAULT_LOCATION_CANVAS.rows,
    grid:
      body.grid === undefined
        ? { unit: DEFAULT_GRID.unit, size: DEFAULT_GRID.size }
        : parseLocationGrid(body.grid),
    background:
      body.background === undefined
        ? DEFAULT_BACKGROUND
        : parseBackground(body.background),
    visibleToPlayers: body.visibleToPlayers === true,
  };
}

export function parseUpdateLocationInput(input: unknown) {
  const body = parseBody(input, 'Location update');
  if (
    body.applyToScenes !== undefined &&
    typeof body.applyToScenes !== 'boolean'
  ) {
    throw invalidPayload('applyToScenes must be a boolean.');
  }
  const name =
    body.name === undefined
      ? undefined
      : parseName(body.name, SCENE_LIMITS.locationNameChars, 'name');
  const grid =
    body.grid === undefined ? undefined : parseLocationGrid(body.grid);
  const background =
    body.background === undefined
      ? undefined
      : parseBackground(body.background);
  const cols = parseLocationCanvasSize(body.cols, 'cols');
  const rows = parseLocationCanvasSize(body.rows, 'rows');
  if (
    body.visibleToPlayers !== undefined &&
    typeof body.visibleToPlayers !== 'boolean'
  ) {
    throw invalidPayload('visibleToPlayers must be a boolean.');
  }
  const visibleToPlayers =
    body.visibleToPlayers === undefined ? undefined : body.visibleToPlayers;
  // Пустой PATCH нечего применять: явная ошибка лучше «успеха» без роста
  // `scenesRev`, на который клиент уже поставил `If-Match`.
  if (
    name === undefined &&
    grid === undefined &&
    background === undefined &&
    cols === undefined &&
    rows === undefined &&
    visibleToPlayers === undefined
  ) {
    throw invalidPayload(
      'Location update needs name, grid, background, cols, rows or visibleToPlayers.',
    );
  }
  return {
    name,
    grid,
    background,
    cols,
    rows,
    visibleToPlayers,
    applyToScenes: body.applyToScenes === true,
  };
}

export function parseIdList(
  value: unknown,
  guard: (candidate: unknown) => candidate is string,
  limit: number,
  label: string,
): string[] {
  if (
    !Array.isArray(value) ||
    value.length > limit ||
    !value.every((id) => guard(id)) ||
    new Set(value).size !== value.length
  ) {
    throw invalidPayload(`ids must be unique ${label} ids.`);
  }
  return value as string[];
}

/**
 * Список для перестановки обязан перечислять все существующие записи ровно
 * один раз. Битая форма — 400; расхождение с текущим набором — 409 с
 * `code: invalid_order`: клиент, скорее всего, отстал от параллельного
 * создания или удаления.
 */
export function assertOrderCovers(
  order: readonly string[],
  existing: readonly { id: string }[],
  label: 'chapter' | 'location',
): void {
  const existingIds = new Set(existing.map((item) => item.id));
  const listed = new Set(order);
  const unknown = order.filter((id) => !existingIds.has(id));
  const missing = existing
    .map((item) => item.id)
    .filter((id) => !listed.has(id));
  if (unknown.length === 0 && missing.length === 0) return;
  throw new PartySceneError(
    409,
    'layout_conflict',
    `The ${label} list changed; reload it before reordering.`,
    {
      code: 'invalid_order',
      ...(unknown.length === 0 ? {} : { unknown }),
      ...(missing.length === 0 ? {} : { missing }),
    },
  );
}

// ─── ПРОВЕРКА РАСКЛАДКИ ────────────────────────────────────────────────────

/** Для валидатора сцена — id, сетка, фон, родитель и порталы. */
function layoutScenesOf(scenes: readonly SceneRecord[]): LayoutScene[] {
  return scenes.map((scene) => ({
    id: scene.id,
    grid: scene.grid,
    background: scene.background,
    ...(scene.chapterId === undefined ? {} : { chapterId: scene.chapterId }),
    ...(scene.locationId === undefined ? {} : { locationId: scene.locationId }),
    ...(scene.portals === undefined ? {} : { portals: scene.portals }),
  }));
}

/**
 * Коды, которые означают нарушенную ссылочную целостность: висячую ссылку,
 * дубль, чужого родителя или портал не в ту сцену. Только они блокируют
 * мутацию до её сборки; конфликты сетки/фона/пересечения/лимитов разбирает
 * итоговая проверка, чтобы явное преобразование (`applyToScenes`) могло их
 * починить.
 */
const REFERENCE_PROBLEM_CODES: ReadonlySet<LayoutProblemCode> = new Set([
  'unknown_chapter',
  'unknown_location',
  'unknown_scene',
  'duplicate_id',
  'duplicate_scene',
  'scene_parent_mismatch',
  'portal_on_non_location',
  'portal_target_self',
  'portal_target_unknown',
  'portal_target_mismatch',
]);

export function checkLayout(
  chapters: readonly PartyChapterRecord[],
  locations: readonly PartyLocationRecord[],
  scenes: readonly SceneRecord[],
): LayoutProblem | null {
  return validateSceneLayout({
    chapters,
    locations,
    scenes: layoutScenesOf(scenes),
  });
}

/**
 * Прочитать сцены и проверить ссылочную целостность сохранённой раскладки.
 * Висячая ссылка, дубль или чужой родитель — уже испорченные данные, поэтому
 * мутация поверх них отвечает `broken_reference`: иначе операция могла бы
 * молча «подчистить» ссылку и скрыть потерю сцены. Конфликты сетки, фона,
 * пересечений и лимитов здесь не блокируют: их увидит проверка кандидата,
 * а `applyToScenes` или перенос сцены могут быть явным исправлением.
 */
export async function readLayoutScenes(
  current: PartyRecordV1,
): Promise<SceneRecord[]> {
  const scenes = await readScenes(current.id, memberIdsOf(current));
  const problem = checkLayout(current.chapters, current.locations, scenes);
  if (problem && REFERENCE_PROBLEM_CODES.has(problem.code)) {
    throw brokenReference(problem);
  }
  return scenes;
}

/**
 * Проверить итоговую раскладку до записи. Ссылочные коды после проверки
 * аргументов возможны только при внешней порче, поэтому это
 * `broken_reference`; остальные коды — конфликт изменения с инвариантами
 * (лимит, сетка, фон, пересечение, порядок).
 */
export function assertCandidateLayout(
  chapters: readonly PartyChapterRecord[],
  locations: readonly PartyLocationRecord[],
  scenes: readonly SceneRecord[],
): void {
  const problem = checkLayout(chapters, locations, scenes);
  if (!problem) return;
  throw layoutError(
    problem,
    REFERENCE_PROBLEM_CODES.has(problem.code)
      ? 'broken_reference'
      : 'layout_conflict',
  );
}

// ─── ЛОК, КОМПЕНСАЦИЯ И ЗАПИСЬ ─────────────────────────────────────────────

export function assertWriter(party: PartyRecordV1, actorUid: string): void {
  assertGm(party, actorUid);
  assertWritable(party);
}

/**
 * Пролог мутаций: лок стола, свежая запись, права, архив и `If-Match` по
 * `scenesRev`. Версия проверяется до чтения сцен и поиска сущностей, чтобы
 * устаревший клиент получал `rev_mismatch`, а не ложные 404.
 */
export async function withLayoutLock<T>(
  party: PartyRecordV1,
  actorUid: string,
  options: LayoutMutationOptions,
  run: (current: PartyRecordV1) => Promise<T>,
): Promise<T> {
  return withSheetLock(`party:${party.id}`, async () => {
    const current = await readPartyRecord(party.id);
    if (!current) throw notFound('Party not found.');
    assertGm(current, actorUid);
    assertWritable(current);
    if (
      options.expectedScenesRev !== undefined &&
      current.scenesRev !== options.expectedScenesRev
    ) {
      throw new PartySceneError(
        409,
        'rev_mismatch',
        'The scene layout changed in another request; reload it.',
        { scenesRev: current.scenesRev },
      );
    }
    return run(current);
  });
}

export interface SceneWrite {
  previous: SceneRecord;
  next: SceneRecord;
}

/**
 * Вернуть уже записанные сцены к исходному виду (в обратном порядке).
 * Ошибка отката не маскирует исходную причину: пишем её в лог, а наружу
 * уходит первая ошибка — расхождение поймает `broken_reference` при чтении.
 */
async function restoreScenes(
  partyId: string,
  writes: readonly SceneWrite[],
): Promise<void> {
  for (let index = writes.length - 1; index >= 0; index -= 1) {
    const { previous } = writes[index];
    try {
      await writeSceneFile(partyId, previous);
    } catch (error) {
      logFailure('parties.scene.restore.failed', error, {
        partyId,
        sceneId: previous.id,
      });
    }
  }
}

/**
 * Записать сцены (если они меняются) и `party.json` как одну логическую
 * операцию. Сбой любой записи откатывает уже записанные сцены; для операций,
 * меняющих только `party.json`, список `writes` пуст.
 */
export async function commitLayoutChange(
  partyId: string,
  writes: readonly SceneWrite[],
  update: (fresh: PartyRecordV1) => PartyRecordV1,
  nowMs: number,
): Promise<PartyRecordV1> {
  const written: SceneWrite[] = [];
  try {
    for (const write of writes) {
      await writeSceneFile(partyId, write.next);
      written.push(write);
    }
    const updated = await updateParty(partyId, update, {
      locked: true,
      keepRevision: true,
      nowMs,
    });
    if (!updated) throw notFound('Party not found.');
    return updated;
  } catch (error) {
    await restoreScenes(partyId, written);
    throw error;
  }
}

export function writeTiming(options: LayoutMutationOptions): {
  nowMs: number;
  now: string;
} {
  const nowMs = options.nowMs ?? Date.now();
  return { nowMs, now: new Date(nowMs).toISOString() };
}

/**
 * Общий пролог изменения локации: найти её в свежей записи, прочитать сцены,
 * собрать карту и время. 404 проверяется до чтения сцен, чтобы чужой id не
 * зависел от состояния раскладки.
 */
export async function loadLocationState(
  current: PartyRecordV1,
  locationId: string,
  options: LayoutMutationOptions,
): Promise<{
  location: PartyLocationRecord;
  scenes: SceneRecord[];
  sceneById: Map<string, SceneRecord>;
  nowMs: number;
  now: string;
}> {
  const location = current.locations.find((item) => item.id === locationId);
  if (!location) throw notFound('Location not found.', { locationId });
  const scenes = await readLayoutScenes(current);
  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  const { nowMs, now } = writeTiming(options);
  return { location, scenes, sceneById, nowMs, now };
}

export function allocateId(
  existing: readonly { id: string }[],
  generate: () => string,
  label: string,
): string {
  const taken = new Set(existing.map((item) => item.id));
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = generate();
    if (!taken.has(id)) return id;
  }
  throw new PartySceneError(
    409,
    'quota_exceeded',
    `Could not allocate a ${label} id.`,
  );
}

/**
 * Сцена с новым родителем: `rev+1`, свежий `updatedAt`, ровно один из
 * `chapterId`/`locationId` (или ни одного). Примитивы, токены и инициатива
 * переносятся без изменений.
 */
export function sceneWithParent(
  previous: SceneRecord,
  now: string,
  parent: { chapterId?: string; locationId?: string },
): SceneRecord {
  const next: SceneRecord = {
    ...previous,
    rev: previous.rev + 1,
    updatedAt: now,
  };
  delete next.chapterId;
  delete next.locationId;
  if (parent.chapterId !== undefined) next.chapterId = parent.chapterId;
  if (parent.locationId !== undefined) next.locationId = parent.locationId;
  return next;
}

/**
 * Убрать из остальных сцен входящие порталы на сцену `removedId`, сохранив
 * их остальные переходы. Меняются только затронутые сцены: `rev+1`, свежий
 * `updatedAt`; пустой список порталов не хранится. Возвращает записи для
 * `commitLayoutChange` (компенсация при сбое) и итоговый набор сцен.
 */
export function stripIncomingPortals(
  scenes: readonly SceneRecord[],
  removedId: string,
  now: string,
): { scenes: SceneRecord[]; writes: SceneWrite[] } {
  const writes: SceneWrite[] = [];
  const nextScenes = scenes.map((scene) => {
    if (scene.id === removedId || scene.portals === undefined) return scene;
    const remaining = scene.portals.filter(
      (portal) => portal.targetSceneId !== removedId,
    );
    if (remaining.length === scene.portals.length) return scene;
    const next: SceneRecord = { ...scene, rev: scene.rev + 1, updatedAt: now };
    if (remaining.length === 0) delete next.portals;
    else next.portals = remaining;
    writes.push({ previous: scene, next });
    return next;
  });
  return { scenes: nextScenes, writes };
}

/**
 * Сцена без собственных порталов (та же ревизия): нужна при уходе сцены из
 * локации, когда `rev`/`updatedAt` уже двигает `sceneWithParent`.
 */
export function withoutPortals(scene: SceneRecord): SceneRecord {
  if (scene.portals === undefined) return scene;
  const next = { ...scene };
  delete next.portals;
  return next;
}

export function requirePlacedScene(
  sceneById: ReadonlyMap<string, SceneRecord>,
  sceneId: string,
  locationId: string,
): SceneRecord {
  const scene = sceneById.get(sceneId);
  if (scene) return scene;
  // Валидатор уже проверил ссылки; сюда попадаем только при порче между
  // проверкой и обходом, но и тогда отвечаем fail closed, а не теряем сцену.
  throw brokenReference({
    code: 'unknown_scene',
    message: `Location ${locationId} places unknown scene ${sceneId}.`,
    sceneId,
    locationId,
  });
}

/**
 * Убрать сцену из всех локаций и (для локации-цели) поставить её в конец
 * расстановки цели. При смене родителя порядок расстановки не важен: обзор
 * сортирует сцены по `sceneOrder`/позиции, а старые локации получают свежий
 * `updatedAt`, потому что их состав изменился.
 */
export function placeInLocations(
  locations: readonly PartyLocationRecord[],
  sceneId: string,
  target: PlaceSceneTarget,
  now: string,
): PartyLocationRecord[] {
  return locations.map((location) => {
    if (target.kind === 'location' && location.id === target.locationId) {
      return {
        ...location,
        scenes: [
          ...location.scenes.filter(
            (placement) => placement.sceneId !== sceneId,
          ),
          { sceneId, x: target.x, y: target.y },
        ],
        updatedAt: now,
      };
    }
    if (!location.scenes.some((placement) => placement.sceneId === sceneId)) {
      return location;
    }
    return {
      ...location,
      scenes: location.scenes.filter(
        (placement) => placement.sceneId !== sceneId,
      ),
      updatedAt: now,
    };
  });
}

/** Сменить только позицию сцены, уже стоящей в этой локации: порядок сохраняем. */
export function movePlacementInLocation(
  locations: readonly PartyLocationRecord[],
  sceneId: string,
  locationId: string,
  point: PlacementPoint,
  now: string,
): PartyLocationRecord[] {
  return locations.map((location) => {
    if (location.id !== locationId) return location;
    return {
      ...location,
      scenes: location.scenes.map((placement) =>
        placement.sceneId === sceneId
          ? { sceneId, x: point.x, y: point.y }
          : placement,
      ),
      updatedAt: now,
    };
  });
}
