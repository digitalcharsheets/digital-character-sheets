import fs from 'node:fs/promises';

import { quarantineFile } from '@/lib/character-quarantine';
import { getPartySceneFile, getPartyScenesDir } from '@/lib/data-dir';
import { withSheetLock } from '@/lib/data-lock';
import { writeJsonAtomic } from '@/lib/fs-atomic';
import { readThroughCache } from '@/lib/read-cache';
import { isSafeId } from '@/lib/security/paths';

import { requireGm } from './access';
import {
  isMemberId,
  isSceneId,
  isScenePrimitiveId,
  isSceneTokenId,
  newSceneId,
} from './ids';
import { jsonByteLength, SCENE_LIMITS } from './limits';
import type { PartyRecordV1 } from './record';
import {
  SCENE_SCHEMA_VERSION,
  type PlayerSceneSummaryView,
  type SceneActiveState,
  type SceneBackground,
  type SceneGrid,
  type SceneGridUnit,
  type SceneInitiative,
  type SceneInitiativeEntry,
  type SceneList,
  type ScenePatch,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
  type SceneToken,
  type SceneTokenKind,
  type SceneTokenSize,
} from './scene-types';
import { assertPartyDirFits, readPartyRecord, updateParty } from './store';

/**
 * ─── LANDMARK: PARTY SCENES ───────────────────────────────────────────────
 * Сцена — векторный JSON (`scenes/<id>.json`), а не картинка: у бэкапа нет
 * media-пайплайна, лимиты предсказуемы, темы работают на тех же токенах.
 * Примитивы и токены лежат одним файлом на локацию, поэтому перетаскивание
 * токена не переписывает участников и гранты стола.
 *
 * Всё, что видит игрок, собирает display-слой отдельно: здесь сцена отдаётся
 * мастеру целиком (включая скрытые токены и подписи). Скрытие — обязанность
 * allowlist-а экрана, а не этого модуля.
 *
 * Запись: `writeJsonAtomic` с `.bak` под локом `party:<id>` вместе с
 * `party.json`, потому что `scenesRev` и `activeSceneId` живут в записи
 * стола. `rev` стола при правке сцены не растёт (`keepRevision`): иначе
 * каждый токен ломал бы `If-Match` переименования стола.
 *
 * Битый файл сцены копируется в карантин и пропускается в списке; файл более
 * новой версии не перезаписывается и не считается битым.
 */

export type PartySceneReason =
  | 'invalid_payload'
  | 'invalid_id'
  | 'not_found'
  | 'gm_required'
  | 'party_archived'
  | 'quota_exceeded'
  | 'rev_mismatch';

export class PartySceneError extends Error {
  readonly status: 400 | 403 | 404 | 409;
  readonly reason: PartySceneReason;
  readonly extra?: Record<string, unknown>;

  constructor(
    status: 400 | 403 | 404 | 409,
    reason: PartySceneReason,
    message: string,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PartySceneError';
    this.status = status;
    this.reason = reason;
    this.extra = extra;
  }
}

/** Внутренний сигнал «поле не прошло проверку»; наружу уходит как 400. */
class ScenePayloadError extends Error {}

const DEFAULT_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'm',
  size: 1,
};

const DEFAULT_BACKGROUND: SceneBackground = 'stone-dark';

const SHAPE_ROLES: ReadonlySet<string> = new Set([
  'floor',
  'wall',
  'door',
  'water',
  'hazard',
  'decor',
]);

const GEOMETRY_KINDS: ReadonlySet<string> = new Set([
  'rect',
  'ellipse',
  'polygon',
  'polyline',
]);

const TOKEN_KINDS: ReadonlySet<string> = new Set(['pc', 'npc', 'enemy']);

const UNIT_VALUES: ReadonlySet<string> = new Set(['ft', 'm']);

const BACKGROUNDS: ReadonlySet<string> = new Set([
  'stone-dark',
  'paper',
  'none',
]);

function invalid(message: string): never {
  throw new ScenePayloadError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    Number.isFinite(Date.parse(value))
  );
}

function toIso(value: string): string {
  return new Date(value).toISOString();
}

function isIntegerInRange(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

/** Шаг сетки — 0.5 клетки: редактор привязывает и контуры, и токены. */
function isSnappedCoordinate(value: unknown, max: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max &&
    Number.isInteger(Math.round(value * 2))
  );
}

function text(
  value: unknown,
  options: { required: boolean; max: number; label: string },
): string {
  if (value === undefined && !options.required) return '';
  if (typeof value !== 'string') invalid(`${options.label} must be a string`);
  const trimmed = value.trim();
  if (options.required && trimmed === '') {
    invalid(`${options.label} is required`);
  }
  if (trimmed.length > options.max) {
    invalid(`${options.label} is longer than ${options.max} characters`);
  }
  return trimmed;
}

function normalizeGrid(value: unknown): SceneGrid {
  if (!isRecord(value)) invalid('grid must be an object');
  if (
    !isIntegerInRange(
      value.cols,
      SCENE_LIMITS.gridMinCols,
      SCENE_LIMITS.gridMaxCols,
    )
  ) {
    invalid(
      `grid.cols must be ${SCENE_LIMITS.gridMinCols}…${SCENE_LIMITS.gridMaxCols}`,
    );
  }
  if (
    !isIntegerInRange(
      value.rows,
      SCENE_LIMITS.gridMinRows,
      SCENE_LIMITS.gridMaxRows,
    )
  ) {
    invalid(
      `grid.rows must be ${SCENE_LIMITS.gridMinRows}…${SCENE_LIMITS.gridMaxRows}`,
    );
  }
  if (typeof value.unit !== 'string' || !UNIT_VALUES.has(value.unit)) {
    invalid('grid.unit must be ft or m');
  }
  if (
    !isIntegerInRange(
      value.size,
      SCENE_LIMITS.cellSizeMin,
      SCENE_LIMITS.cellSizeMax,
    )
  ) {
    invalid('grid.size is out of range');
  }
  return {
    cols: value.cols as number,
    rows: value.rows as number,
    unit: value.unit as SceneGridUnit,
    size: value.size as number,
  };
}

function normalizeBackground(value: unknown): SceneBackground {
  if (typeof value !== 'string' || !BACKGROUNDS.has(value)) {
    invalid('background is not supported');
  }
  return value as SceneBackground;
}

function normalizePoint(value: unknown, grid: SceneGrid): ScenePoint {
  if (!isRecord(value)) invalid('point must be an object');
  if (!isSnappedCoordinate(value.x, grid.cols)) {
    invalid(`point.x must be snapped inside 0…${grid.cols}`);
  }
  if (!isSnappedCoordinate(value.y, grid.rows)) {
    invalid(`point.y must be snapped inside 0…${grid.rows}`);
  }
  return { x: value.x as number, y: value.y as number };
}

function normalizeOpacity(value: unknown): number {
  if (value === undefined) return 1;
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < SCENE_LIMITS.opacityMin ||
    value > SCENE_LIMITS.opacityMax
  ) {
    invalid(
      `opacity must be ${SCENE_LIMITS.opacityMin}…${SCENE_LIMITS.opacityMax}`,
    );
  }
  return value;
}

function normalizePoints(
  value: unknown,
  grid: SceneGrid,
  min: number = SCENE_LIMITS.minPointsPerPrimitive,
): ScenePoint[] {
  if (!Array.isArray(value)) invalid('geometry.points must be an array');
  if (value.length < min || value.length > SCENE_LIMITS.pointsPerPrimitive) {
    invalid(
      `geometry.points must be ${min}…${SCENE_LIMITS.pointsPerPrimitive}`,
    );
  }
  return value.map((point) => normalizePoint(point, grid));
}

/** Дырки полигона: кольцо минимум из трёх точек. */
function normalizeHoles(value: unknown, grid: SceneGrid): ScenePoint[][] {
  if (!Array.isArray(value)) invalid('geometry.holes must be an array');
  if (value.length > SCENE_LIMITS.pointsPerPrimitive) {
    invalid('too many polygon holes');
  }
  return value.map((ring) => normalizePoints(ring, grid, 3));
}

/** Положительный размер в клетках с шагом 0.5 (не меньше 0.5). */
function normalizeExtent(value: unknown, max: number, label: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0.5 ||
    value > max ||
    !Number.isInteger(Math.round(value * 2))
  ) {
    invalid(`${label} must be 0.5…${max} with step 0.5`);
  }
  return value;
}

type SceneGeometryPayload = Pick<SceneShapePrimitive, 'kind'> &
  Record<string, unknown>;

function normalizeGeometry(
  value: unknown,
  grid: SceneGrid,
): SceneGeometryPayload {
  if (!isRecord(value)) invalid('primitive.geometry must be an object');
  if (typeof value.kind !== 'string' || !GEOMETRY_KINDS.has(value.kind)) {
    invalid('primitive.geometry.kind is not supported');
  }
  if (value.kind === 'rect') {
    if (!isSnappedCoordinate(value.x, grid.cols - 0.5)) {
      invalid('rect.x is outside the grid');
    }
    if (!isSnappedCoordinate(value.y, grid.rows - 0.5)) {
      invalid('rect.y is outside the grid');
    }
    const x = value.x as number;
    const y = value.y as number;
    const w = normalizeExtent(value.w, grid.cols - x, 'rect.w');
    const h = normalizeExtent(value.h, grid.rows - y, 'rect.h');
    return { kind: 'rect', x, y, w, h };
  }
  if (value.kind === 'ellipse') {
    if (!isSnappedCoordinate(value.cx, grid.cols)) {
      invalid('ellipse.cx is outside the grid');
    }
    if (!isSnappedCoordinate(value.cy, grid.rows)) {
      invalid('ellipse.cy is outside the grid');
    }
    const cx = value.cx as number;
    const cy = value.cy as number;
    const rx = normalizeExtent(
      value.rx,
      Math.min(cx, grid.cols - cx) || grid.cols,
      'ellipse.rx',
    );
    const ry = normalizeExtent(
      value.ry,
      Math.min(cy, grid.rows - cy) || grid.rows,
      'ellipse.ry',
    );
    if (cx - rx < 0 || cx + rx > grid.cols) invalid('ellipse exceeds grid');
    if (cy - ry < 0 || cy + ry > grid.rows) invalid('ellipse exceeds grid');
    return { kind: 'ellipse', cx, cy, rx, ry };
  }
  const points = normalizePoints(
    value.points,
    grid,
    value.kind === 'polygon' ? 3 : SCENE_LIMITS.minPointsPerPrimitive,
  );
  if (value.kind === 'polygon' && value.holes !== undefined) {
    const holes = normalizeHoles(value.holes, grid);
    return { kind: 'polygon', points, holes };
  }
  if (value.holes !== undefined) invalid('holes are allowed for polygons only');
  if (value.kind === 'polyline' && value.width !== undefined) {
    if (
      typeof value.width !== 'number' ||
      !Number.isFinite(value.width) ||
      value.width < SCENE_LIMITS.strokeWidthMin ||
      value.width > SCENE_LIMITS.strokeWidthMax
    ) {
      invalid(
        `polyline.width must be ${SCENE_LIMITS.strokeWidthMin}…${SCENE_LIMITS.strokeWidthMax}`,
      );
    }
    return {
      kind: 'polyline',
      points,
      ...(value.width === undefined ? {} : { width: value.width }),
    };
  }
  if (value.width !== undefined) invalid('width is allowed for polylines only');
  return { kind: value.kind as 'polygon' | 'polyline', points };
}

function normalizePrimitive(value: unknown, grid: SceneGrid): ScenePrimitive {
  if (!isRecord(value)) invalid('primitive must be an object');
  if (!isScenePrimitiveId(value.id)) invalid('primitive id is invalid');
  const opacity = normalizeOpacity(value.opacity);

  if (value.kind === 'label') {
    if (!isSnappedCoordinate(value.x, grid.cols)) {
      invalid('label.x is outside the grid');
    }
    if (!isSnappedCoordinate(value.y, grid.rows)) {
      invalid('label.y is outside the grid');
    }
    let size: number | undefined;
    if (value.size !== undefined) {
      if (
        typeof value.size !== 'number' ||
        !Number.isFinite(value.size) ||
        value.size < SCENE_LIMITS.labelSizeMin ||
        value.size > SCENE_LIMITS.labelSizeMax
      ) {
        invalid(
          `label.size must be ${SCENE_LIMITS.labelSizeMin}…${SCENE_LIMITS.labelSizeMax}`,
        );
      }
      size = value.size;
    }
    return {
      id: value.id,
      kind: 'label',
      x: value.x as number,
      y: value.y as number,
      text: text(value.text, {
        required: true,
        max: SCENE_LIMITS.labelChars,
        label: 'label.text',
      }),
      opacity,
      ...(size === undefined ? {} : { size }),
    };
  }

  if (typeof value.role !== 'string' || !SHAPE_ROLES.has(value.role)) {
    invalid('primitive.role is not supported');
  }
  if (value.dash !== undefined && typeof value.dash !== 'boolean') {
    invalid('primitive.dash must be a boolean');
  }
  if (value.dashSpacing !== undefined) {
    if (
      typeof value.dashSpacing !== 'number' ||
      !Number.isFinite(value.dashSpacing) ||
      value.dashSpacing < SCENE_LIMITS.dashSpacingMin ||
      value.dashSpacing > SCENE_LIMITS.dashSpacingMax
    ) {
      invalid(
        `primitive.dashSpacing must be ${SCENE_LIMITS.dashSpacingMin}…${SCENE_LIMITS.dashSpacingMax}`,
      );
    }
  }
  const geometry = normalizeGeometry(value, grid);
  const primitive = {
    id: value.id,
    role: value.role as ScenePrimitiveRole,
    opacity,
    ...geometry,
    ...(value.dash === true ? { dash: true } : {}),
    ...(value.dashSpacing === undefined
      ? {}
      : { dashSpacing: value.dashSpacing }),
  } as SceneShapePrimitive;
  if (value.label !== undefined) {
    primitive.label = text(value.label, {
      required: false,
      max: SCENE_LIMITS.labelChars,
      label: 'primitive.label',
    });
  }
  return primitive;
}

/**
 * Миграция примитива схемы v1: старые «типы» были одновременно геометрией и
 * ролью. Контуры floor/water/hazard становятся полигонами, wall/door —
 * ломаными (как их и рисовал рендерер v1), label остаётся меткой.
 */
function migratePrimitiveV1(value: unknown): unknown {
  if (!isRecord(value)) return value;
  if (value.type === 'label') {
    return {
      id: value.id,
      kind: 'label',
      x: value.x,
      y: value.y,
      text: value.text,
      opacity: 1,
    };
  }
  const role = value.type;
  if (typeof role !== 'string') return value;
  // Плоский примитив v2: `kind` лежит рядом с `role`, а не во вложенном
  // `geometry` — иначе `normalizeGeometry` не находит `kind` и сцена уходит
  // в карантин.
  const geometry =
    role === 'wall' || role === 'door'
      ? { kind: 'polyline' as const, points: value.points }
      : { kind: 'polygon' as const, points: value.points };
  return {
    id: value.id,
    role,
    ...geometry,
    opacity: 1,
    ...(value.label === undefined ? {} : { label: value.label }),
  };
}

/**
 * `memberIds: null` — этап патча, когда состав стола ещё не подставлен:
 * проверяется только формат `m_…`. Финальный разбор сверяет участника с
 * составом, поэтому чужой `memberId` на диск не попадёт.
 *
 * `strictMembership: false` — чтение с диска: участник мог выйти из стола, и
 * сцена обязана остаться читаемой. Такая связь отбрасывается в памяти
 * (токен остаётся с подписью), а не превращает весь файл в карантин.
 */
/** Папка сцены: до 40 символов, пустая строка = без папки. */
function normalizeFolder(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') invalid('scene.folder must be a string');
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if ([...trimmed].length > 40) invalid('scene.folder is too long');
  return trimmed;
}

function normalizeToken(
  value: unknown,
  grid: SceneGrid,
  memberIds: ReadonlySet<string> | null,
  strictMembership: boolean,
): SceneToken {
  if (!isRecord(value)) invalid('token must be an object');
  if (!isSceneTokenId(value.id)) invalid('token id is invalid');
  if (typeof value.kind !== 'string' || !TOKEN_KINDS.has(value.kind)) {
    invalid('token kind is not supported');
  }
  const kind = value.kind as SceneTokenKind;
  if (value.size !== 1 && value.size !== 2 && value.size !== 3) {
    invalid('token size must be 1, 2 or 3');
  }
  const size = value.size as SceneTokenSize;
  const maxX = grid.cols - size;
  const maxY = grid.rows - size;
  if (!isSnappedCoordinate(value.x, maxX)) {
    invalid(`token.x must be snapped inside 0…${maxX}`);
  }
  if (!isSnappedCoordinate(value.y, maxY)) {
    invalid(`token.y must be snapped inside 0…${maxY}`);
  }

  let memberId: string | undefined;
  if (value.memberId !== undefined) {
    if (kind !== 'pc') invalid('memberId is allowed for pc tokens only');
    if (!isMemberId(value.memberId)) invalid('token.memberId is invalid');
    if (memberIds !== null && !memberIds.has(value.memberId)) {
      if (strictMembership) {
        invalid('token.memberId is not a member of the party');
      }
    } else {
      memberId = value.memberId;
    }
  }
  let characterId: string | undefined;
  if (value.characterId !== undefined) {
    if (!isSafeId(value.characterId)) invalid('token.characterId is invalid');
    characterId = value.characterId;
  }
  if (value.visible !== undefined && typeof value.visible !== 'boolean') {
    invalid('token.visible must be a boolean');
  }
  if (value.showHp !== undefined && typeof value.showHp !== 'boolean') {
    invalid('token.showHp must be a boolean');
  }
  const opacity =
    value.opacity === undefined ? undefined : normalizeOpacity(value.opacity);
  const manualVitals = normalizeManualVitals(value.manualVitals);

  return {
    id: value.id,
    kind,
    ...(memberId === undefined ? {} : { memberId }),
    ...(characterId === undefined ? {} : { characterId }),
    label: text(value.label, {
      required: true,
      max: SCENE_LIMITS.labelChars,
      label: 'token.label',
    }),
    x: value.x as number,
    y: value.y as number,
    size,
    visible: value.visible !== false,
    // HP на экране по умолчанию видно у PC и скрыто у NPC/врагов.
    showHp: value.showHp === undefined ? kind === 'pc' : value.showHp === true,
    ...(opacity === undefined ? {} : { opacity }),
    ...(manualVitals === undefined ? {} : { manualVitals }),
  };
}

/**
 * Ручные виталии «несвязанного» токена: целые, максимум ≥ 1, текущее не
 * больше максимума. Проверяются как данные сцены, а не как лист: сервер не
 * знает, как редакция считает здоровье.
 */
/**
 * Инициатива сцены. При чтении с диска `tokenIds` — полный набор токенов,
 * поэтому строка без токена делает сцену невалидной; в патче `tokenIds:null`
 * проверяет только форму, а состав сверяет финальный разбор сцены.
 */
function normalizeInitiative(
  value: unknown,
  tokenIds: ReadonlySet<string> | null,
): SceneInitiative {
  if (!isRecord(value)) invalid('scene.initiative must be an object');
  if (typeof value.enabled !== 'boolean') {
    invalid('initiative.enabled must be a boolean');
  }
  if (
    typeof value.round !== 'number' ||
    !Number.isInteger(value.round) ||
    value.round < 1 ||
    value.round > 999
  ) {
    invalid('initiative.round must be an integer 1…999');
  }
  if (!Array.isArray(value.entries)) {
    invalid('initiative.entries must be an array');
  }
  if (value.entries.length > SCENE_LIMITS.tokensPerScene) {
    invalid('initiative.entries is too long');
  }
  const seen = new Set<string>();
  const entries: SceneInitiativeEntry[] = value.entries.map((raw) => {
    if (!isRecord(raw)) invalid('initiative entry must be an object');
    if (!isSceneTokenId(raw.tokenId)) invalid('initiative tokenId is invalid');
    if (tokenIds !== null && !tokenIds.has(raw.tokenId)) {
      invalid('initiative entry references an unknown token');
    }
    if (seen.has(raw.tokenId)) invalid('duplicate initiative token');
    seen.add(raw.tokenId);
    if (
      typeof raw.value !== 'number' ||
      !Number.isInteger(raw.value) ||
      raw.value < -999 ||
      raw.value > 999
    ) {
      invalid('initiative.value must be an integer -999…999');
    }
    return { tokenId: raw.tokenId, value: raw.value };
  });
  const turnTokenId =
    value.turnTokenId === null || value.turnTokenId === undefined
      ? null
      : value.turnTokenId;
  if (turnTokenId !== null) {
    if (!isSceneTokenId(turnTokenId))
      invalid('initiative.turnTokenId is invalid');
    if (!seen.has(turnTokenId)) {
      invalid('initiative.turnTokenId must be in entries');
    }
  }
  return {
    enabled: value.enabled,
    round: value.round,
    turnTokenId,
    entries,
  };
}

function normalizeManualVitals(
  value: unknown,
): SceneToken['manualVitals'] | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) invalid('token.manualVitals must be an object');
  const { current, max } = value;
  if (
    typeof current !== 'number' ||
    !Number.isInteger(current) ||
    current < 0 ||
    current > SCENE_LIMITS.manualVitalsMax
  ) {
    invalid(
      `manualVitals.current must be an integer 0…${SCENE_LIMITS.manualVitalsMax}`,
    );
  }
  if (
    typeof max !== 'number' ||
    !Number.isInteger(max) ||
    max < 1 ||
    max > SCENE_LIMITS.manualVitalsMax
  ) {
    invalid(
      `manualVitals.max must be an integer 1…${SCENE_LIMITS.manualVitalsMax}`,
    );
  }
  if (current > max) invalid('manualVitals.current cannot exceed max');
  return { current, max };
}

/**
 * Строгий разбор одной сцены. Всё, что не прошло проверку, бросает
 * `ScenePayloadError`: для файла это значит «не сцена» (карантин), для тела
 * запроса — `400 invalid_payload`.
 */
function parseSceneValue(
  value: unknown,
  memberIds: ReadonlySet<string> | null,
  strictMembership: boolean,
): SceneRecord {
  if (!isRecord(value)) invalid('scene must be an object');
  if (value.v !== 1 && value.v !== SCENE_SCHEMA_VERSION) {
    invalid('scene version is not supported');
  }
  const legacy = value.v === 1;
  if (!isSceneId(value.id)) invalid('scene id is invalid');

  const name = text(value.name, {
    required: true,
    max: SCENE_LIMITS.nameChars,
    label: 'name',
  });
  const grid = normalizeGrid(value.grid);
  const background = normalizeBackground(value.background);

  if (!Array.isArray(value.primitives)) {
    invalid('scene.primitives must be an array');
  }
  if (value.primitives.length > SCENE_LIMITS.primitivesPerScene) {
    invalid(
      `scene.primitives is longer than ${SCENE_LIMITS.primitivesPerScene}`,
    );
  }
  const primitiveIds = new Set<string>();
  const primitives: ScenePrimitive[] = [];
  let totalPoints = 0;
  for (const raw of value.primitives) {
    const primitive = normalizePrimitive(
      legacy ? migratePrimitiveV1(raw) : raw,
      grid,
    );
    if (primitiveIds.has(primitive.id)) invalid('duplicate primitive id');
    primitiveIds.add(primitive.id);
    if (primitive.kind !== 'label') {
      totalPoints +=
        primitive.kind === 'polygon' || primitive.kind === 'polyline'
          ? primitive.points.length
          : 4;
      if (primitive.kind === 'polygon' && primitive.holes) {
        totalPoints += primitive.holes.reduce(
          (sum, ring) => sum + ring.length,
          0,
        );
      }
    }
    primitives.push(primitive);
  }
  if (totalPoints > SCENE_LIMITS.totalPointsPerScene) {
    invalid(`scene.points is longer than ${SCENE_LIMITS.totalPointsPerScene}`);
  }

  if (!Array.isArray(value.tokens)) invalid('scene.tokens must be an array');
  if (value.tokens.length > SCENE_LIMITS.tokensPerScene) {
    invalid(`scene.tokens is longer than ${SCENE_LIMITS.tokensPerScene}`);
  }
  const tokenIds = new Set<string>();
  const tokens: SceneToken[] = [];
  for (const raw of value.tokens) {
    const token = normalizeToken(raw, grid, memberIds, strictMembership);
    if (tokenIds.has(token.id)) invalid('duplicate token id');
    tokenIds.add(token.id);
    tokens.push(token);
  }

  if (
    typeof value.rev !== 'number' ||
    !Number.isInteger(value.rev) ||
    value.rev < 1
  ) {
    invalid('scene rev is invalid');
  }
  if (!isValidDate(value.createdAt) || !isValidDate(value.updatedAt)) {
    invalid('scene timestamps are invalid');
  }
  if (
    value.visibleToPlayers !== undefined &&
    typeof value.visibleToPlayers !== 'boolean'
  ) {
    invalid('scene.visibleToPlayers must be a boolean');
  }
  const folder = normalizeFolder(value.folder);
  const allTokenIds = new Set(tokens.map((token) => token.id));
  const initiative =
    value.initiative === undefined
      ? undefined
      : normalizeInitiative(value.initiative, allTokenIds);

  return {
    v: SCENE_SCHEMA_VERSION,
    id: value.id,
    name,
    grid,
    background,
    primitives,
    tokens,
    visibleToPlayers: value.visibleToPlayers === true,
    ...(folder === undefined ? {} : { folder }),
    ...(initiative === undefined ? {} : { initiative }),
    rev: value.rev,
    createdAt: toIso(value.createdAt),
    updatedAt: toIso(value.updatedAt),
  };
}

/** Сцена с диска или `null`; битый файл сцены не роняет список. */
export function normalizeSceneRecord(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
): SceneRecord | null {
  try {
    return parseSceneValue(value, memberIds, false);
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}

function assertGm(party: PartyRecordV1, actorUid: string): void {
  if (!requireGm(party, actorUid)) {
    throw new PartySceneError(403, 'gm_required', 'Only the GM can do this.');
  }
}

function assertWritable(party: PartyRecordV1): void {
  if (party.archivedAt) {
    throw new PartySceneError(
      403,
      'party_archived',
      'An archived party is read-only.',
    );
  }
}

function memberIdsOf(party: PartyRecordV1): Set<string> {
  return new Set(party.members.map((member) => member.id));
}

async function readSceneFile(
  partyId: string,
  sceneId: string,
  memberIds: ReadonlySet<string>,
): Promise<SceneRecord | null> {
  const filePath = getPartySceneFile(partyId, sceneId);
  if (!filePath) return null;

  const record = await readThroughCache<SceneRecord>(filePath, (raw) =>
    normalizeSceneRecord(JSON.parse(raw) as unknown, memberIds),
  );
  if (record) return record;

  let exists = false;
  try {
    exists = (await fs.stat(filePath)).isFile();
  } catch {
    exists = false;
  }
  if (!exists) return null;

  // Более новую версию не карантиним и не перезаписываем: писать поверх неё
  // всё равно нельзя, а оператор увидит причину в журнале.
  let newer = false;
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(filePath, 'utf8'));
    newer =
      isRecord(parsed) &&
      typeof parsed.v === 'number' &&
      parsed.v > SCENE_SCHEMA_VERSION;
  } catch {
    newer = false;
  }
  if (newer) return null;

  await quarantineFile(filePath, {
    group: 'parties',
    name: `${partyId}-${sceneId}`,
    reason: 'файл сцены не разобрался',
    report: { kind: 'party', id: partyId },
  });
  return null;
}

/** Файлы сцен в каталоге: имена проверяются как id, порядок не важен. */
async function listSceneFiles(
  partyId: string,
): Promise<Array<{ id: string; file: string }>> {
  const dir = getPartyScenesDir(partyId);
  if (!dir) return [];
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      console.error('Failed to list party scenes:', error);
    }
    return [];
  }
  const result: Array<{ id: string; file: string }> = [];
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    const id = entry.slice(0, -'.json'.length);
    if (!isSceneId(id)) continue;
    const file = getPartySceneFile(partyId, id);
    if (file) result.push({ id, file });
  }
  return result;
}

async function writeSceneFile(
  partyId: string,
  record: SceneRecord,
): Promise<void> {
  const dir = getPartyScenesDir(partyId);
  const filePath = getPartySceneFile(partyId, record.id);
  if (!dir || !filePath) {
    throw new PartySceneError(404, 'not_found', 'Party not found.');
  }
  if (jsonByteLength(record) > SCENE_LIMITS.sceneFileBytes) {
    throw new PartySceneError(
      409,
      'quota_exceeded',
      'The scene exceeds its byte limit.',
      { limit: 'bytes' },
    );
  }
  await assertPartyDirFits(partyId, jsonByteLength(record));
  await fs.mkdir(dir, { recursive: true });
  await writeJsonAtomic(filePath, record, { backup: true });
}

async function removeSceneFile(
  partyId: string,
  sceneId: string,
): Promise<void> {
  const filePath = getPartySceneFile(partyId, sceneId);
  if (!filePath) return;
  for (const target of [filePath, `${filePath}.bak`]) {
    try {
      await fs.unlink(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
    }
  }
}

function sortByCreatedAt<T extends { createdAt: string; id: string }>(
  items: T[],
): T[] {
  return [...items].sort((left, right) =>
    left.createdAt === right.createdAt
      ? left.id.localeCompare(right.id)
      : left.createdAt.localeCompare(right.createdAt),
  );
}

function sortBySceneOrder(
  records: SceneRecord[],
  order: readonly string[] | undefined,
): SceneRecord[] {
  const index = new Map((order ?? []).map((id, position) => [id, position]));
  return [...records].sort((left, right) => {
    const leftIndex = index.get(left.id);
    const rightIndex = index.get(right.id);
    if (leftIndex !== undefined || rightIndex !== undefined) {
      return (
        (leftIndex ?? Number.MAX_SAFE_INTEGER) -
        (rightIndex ?? Number.MAX_SAFE_INTEGER)
      );
    }
    return left.createdAt === right.createdAt
      ? left.id.localeCompare(right.id)
      : left.createdAt.localeCompare(right.createdAt);
  });
}

async function readScenes(
  partyId: string,
  memberIds: ReadonlySet<string>,
): Promise<SceneRecord[]> {
  const files = await listSceneFiles(partyId);
  const records: SceneRecord[] = [];
  for (const entry of files) {
    const record = await readSceneFile(partyId, entry.id, memberIds);
    if (record) records.push(record);
  }
  return sortByCreatedAt(records);
}

/**
 * Список сцен мастера. Архивный стол читается, но не правится: список нужен,
 * чтобы показать, что было на экране до архивации.
 */
export async function listPartyScenes(
  party: PartyRecordV1,
  actorUid: string,
): Promise<SceneList> {
  assertGm(party, actorUid);
  const records = sortBySceneOrder(
    await readScenes(party.id, memberIdsOf(party)),
    party.sceneOrder,
  );
  const activeSceneId = party.activeSceneId ?? null;
  return {
    scenes: records.map((record) => ({
      id: record.id,
      name: record.name,
      grid: record.grid,
      background: record.background,
      rev: record.rev,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      primitiveCount: record.primitives.length,
      tokenCount: record.tokens.length,
      visibleTokenCount: record.tokens.filter((token) => token.visible).length,
      active: record.id === activeSceneId,
      visibleToPlayers: record.visibleToPlayers,
      ...(record.folder === undefined ? {} : { folder: record.folder }),
    })),
    activeSceneId,
    scenesRev: party.scenesRev,
  };
}

/**
 * Сцены, которые мастер разрешил игрокам: список без счётчиков и скрытых
 * токенов. Чтение каждой сцены — как для мастера (миграция v1→v2 на лету),
 * но фильтр `visibleToPlayers` применяется здесь, а не в UI.
 */
export async function listPlayerVisibleScenes(
  party: PartyRecordV1,
): Promise<PlayerSceneSummaryView[]> {
  const records = await readScenes(party.id, memberIdsOf(party));
  return records
    .filter((record) => record.visibleToPlayers)
    .map((record) => ({
      id: record.id,
      name: record.name,
      grid: { ...record.grid },
      background: record.background,
      updatedAt: record.updatedAt,
    }));
}

/** Одна разрешённая сцена целиком; `null` — нет сцены или она не открыта. */
export async function readPlayerVisibleScene(
  party: PartyRecordV1,
  sceneId: string,
): Promise<SceneRecord | null> {
  if (!isSceneId(sceneId)) return null;
  const scene = await readSceneFile(party.id, sceneId, memberIdsOf(party));
  return scene?.visibleToPlayers ? scene : null;
}

/**
 * Активная сцена для публичного экрана. Отдельный вход, а не `getPartyScene`:
 * display-слой не должен получать доступ к произвольной сцене по id и не
 * проверяет права — валидацию токена уже сделал `resolvePartyDisplay`.
 */
export async function readActivePartyScene(
  party: PartyRecordV1,
): Promise<SceneRecord | null> {
  const sceneId = party.activeSceneId;
  if (!sceneId) return null;
  return readSceneFile(party.id, sceneId, memberIdsOf(party));
}

/** Одна сцена целиком; мастер видит и скрытые токены. */
export async function getPartyScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string,
): Promise<SceneRecord> {
  assertGm(party, actorUid);
  if (!isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }
  const record = await readSceneFile(party.id, sceneId, memberIdsOf(party));
  if (!record) {
    throw new PartySceneError(404, 'not_found', 'Scene not found.');
  }
  return record;
}

/** Создать сцену; первая сцена (или замена пропавшей) сразу активна. */
export async function createPartyScene(
  party: PartyRecordV1,
  actorUid: string,
  input: unknown,
  options: { nowMs?: number } = {},
): Promise<SceneRecord> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isRecord(input)) {
    throw new PartySceneError(
      400,
      'invalid_payload',
      'Scene must be an object.',
    );
  }

  const nowMs = options.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();
  const { name, grid, background } = asPayload(() => ({
    name: text(input.name, {
      required: true,
      max: SCENE_LIMITS.nameChars,
      label: 'name',
    }),
    grid:
      input.grid === undefined
        ? { ...DEFAULT_GRID }
        : normalizeGrid(input.grid),
    background:
      input.background === undefined
        ? DEFAULT_BACKGROUND
        : normalizeBackground(input.background),
  }));

  return withSheetLock(`party:${party.id}`, async () => {
    const current = await readPartyRecord(party.id);
    if (!current) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    assertGm(current, actorUid);
    assertWritable(current);

    const memberIds = memberIdsOf(current);
    const files = await listSceneFiles(party.id);
    if (files.length >= SCENE_LIMITS.scenesPerParty) {
      throw new PartySceneError(
        409,
        'quota_exceeded',
        `A party holds at most ${SCENE_LIMITS.scenesPerParty} scenes.`,
        { limit: 'scenes' },
      );
    }

    const id = await allocateSceneId(party.id);
    const record: SceneRecord = {
      v: SCENE_SCHEMA_VERSION,
      id,
      name,
      grid,
      background,
      primitives: [],
      tokens: [],
      visibleToPlayers: false,
      rev: 1,
      createdAt: now,
      updatedAt: now,
    };
    await writeSceneFile(party.id, record);

    const keepActive =
      current.activeSceneId !== undefined &&
      (await readSceneFile(party.id, current.activeSceneId, memberIds)) !==
        null;
    const updated = await updateParty(
      party.id,
      (fresh) => ({
        ...fresh,
        scenesRev: fresh.scenesRev + 1,
        sceneOrder: [...(fresh.sceneOrder ?? []), record.id],
        ...(keepActive ? {} : { activeSceneId: record.id }),
      }),
      { locked: true, keepRevision: true, nowMs },
    );
    if (!updated) {
      await removeSceneFile(party.id, id);
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return record;
  });
}

/** Правка сцены: `expectedRev` — `rev` из `If-Match`, `any` — без сверки. */
export async function updatePartyScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string,
  input: unknown,
  expectedRev: number | 'any',
  options: { nowMs?: number } = {},
): Promise<SceneRecord> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }
  if (!isRecord(input)) {
    throw new PartySceneError(
      400,
      'invalid_payload',
      'Scene must be an object.',
    );
  }

  const nowMs = options.nowMs ?? Date.now();
  return withSheetLock(`party:${party.id}`, async () => {
    const current = await readPartyRecord(party.id);
    if (!current) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    assertGm(current, actorUid);
    assertWritable(current);

    const memberIds = memberIdsOf(current);
    const existing = await readSceneFile(party.id, sceneId, memberIds);
    if (!existing) {
      throw new PartySceneError(404, 'not_found', 'Scene not found.');
    }
    if (expectedRev !== 'any' && existing.rev !== expectedRev) {
      throw new PartySceneError(
        409,
        'rev_mismatch',
        'The scene changed in another request.',
        { rev: existing.rev },
      );
    }

    const patch = asPayload(() => parseScenePatch(input, existing.grid));
    const candidate: SceneRecord = {
      ...existing,
      ...(patch.name === undefined ? {} : { name: patch.name }),
      ...(patch.grid === undefined ? {} : { grid: patch.grid }),
      ...(patch.background === undefined
        ? {}
        : { background: patch.background }),
      ...(patch.primitives === undefined
        ? {}
        : { primitives: patch.primitives }),
      ...(patch.tokens === undefined ? {} : { tokens: patch.tokens }),
      ...(patch.visibleToPlayers === undefined
        ? {}
        : { visibleToPlayers: patch.visibleToPlayers }),
      ...(patch.folder === undefined
        ? {}
        : patch.folder === null
          ? { folder: undefined }
          : { folder: patch.folder }),
      ...(patch.initiative === undefined
        ? {}
        : { initiative: patch.initiative }),
      rev: existing.rev + 1,
      updatedAt: new Date(nowMs).toISOString(),
    };
    // Единый разбор кандидата: правка не может протащить то, что не пройдёт
    // проверку при следующем чтении с диска.
    const record = asPayload(() => parseSceneValue(candidate, memberIds, true));
    await writeSceneFile(party.id, record);

    const updated = await updateParty(
      party.id,
      (fresh) => ({ ...fresh, scenesRev: fresh.scenesRev + 1 }),
      { locked: true, keepRevision: true, nowMs },
    );
    if (!updated) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return record;
  });
}

/** Удалить сцену; если она была активной, экран переходит на соседнюю. */
export async function deletePartyScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string,
  options: { nowMs?: number } = {},
): Promise<SceneActiveState> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }

  return withSheetLock(`party:${party.id}`, async () => {
    const current = await readPartyRecord(party.id);
    if (!current) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    assertGm(current, actorUid);
    assertWritable(current);

    const memberIds = memberIdsOf(current);
    const existing = await readSceneFile(party.id, sceneId, memberIds);
    if (!existing) {
      throw new PartySceneError(404, 'not_found', 'Scene not found.');
    }
    await removeSceneFile(party.id, sceneId);

    const remaining = await readScenes(party.id, memberIds);
    const nextActive =
      current.activeSceneId === sceneId
        ? (remaining[0]?.id ?? null)
        : (current.activeSceneId ?? null);

    const updated = await updateParty(
      party.id,
      (fresh) => {
        const next = { ...fresh, scenesRev: fresh.scenesRev + 1 };
        if (next.sceneOrder) {
          next.sceneOrder = next.sceneOrder.filter((id) => id !== sceneId);
        }
        if (nextActive === null) delete next.activeSceneId;
        else next.activeSceneId = nextActive;
        return next;
      },
      { locked: true, keepRevision: true, nowMs: options.nowMs },
    );
    if (!updated) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return {
      activeSceneId: updated.activeSceneId ?? null,
      scenesRev: updated.scenesRev,
    };
  });
}

/** Сохранить порядок сцен мастера (перетаскивание в списке). */
export async function reorderPartyScenes(
  party: PartyRecordV1,
  actorUid: string,
  ids: unknown,
  options: { nowMs?: number } = {},
): Promise<SceneList> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (
    !Array.isArray(ids) ||
    ids.length > SCENE_LIMITS.scenesPerParty ||
    !ids.every((id) => isSceneId(id)) ||
    new Set(ids).size !== ids.length
  ) {
    throw new PartySceneError(
      400,
      'invalid_payload',
      'ids must be unique scene ids.',
    );
  }
  const order = ids as string[];
  return withSheetLock(`party:${party.id}`, async () => {
    const current = await readPartyRecord(party.id);
    if (!current) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    assertGm(current, actorUid);
    assertWritable(current);
    const files = await listSceneFiles(party.id);
    const existing = new Set(files.map((file) => file.id));
    if (
      order.length !== existing.size ||
      order.some((id) => !existing.has(id))
    ) {
      throw new PartySceneError(
        409,
        'rev_mismatch',
        'The scene set changed; reload the list.',
      );
    }
    const updated = await updateParty(
      party.id,
      (fresh) => ({
        ...fresh,
        sceneOrder: order,
        scenesRev: fresh.scenesRev + 1,
      }),
      { locked: true, keepRevision: true, nowMs: options.nowMs },
    );
    if (!updated) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return listPartyScenes(updated, actorUid);
  });
}

/** Выбрать активную сцену (или снять выбор — экран останется пустым). */
export async function setPartyActiveScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string | null,
  options: { nowMs?: number } = {},
): Promise<SceneActiveState> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (sceneId !== null && !isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }

  return withSheetLock(`party:${party.id}`, async () => {
    const current = await readPartyRecord(party.id);
    if (!current) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    assertGm(current, actorUid);
    assertWritable(current);

    if (sceneId !== null) {
      const scene = await readSceneFile(
        party.id,
        sceneId,
        memberIdsOf(current),
      );
      if (!scene) {
        throw new PartySceneError(404, 'not_found', 'Scene not found.');
      }
    }

    const updated = await updateParty(
      party.id,
      (fresh) => {
        const next = { ...fresh, scenesRev: fresh.scenesRev + 1 };
        if (sceneId === null) delete next.activeSceneId;
        else next.activeSceneId = sceneId;
        return next;
      },
      { locked: true, keepRevision: true, nowMs: options.nowMs },
    );
    if (!updated) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return {
      activeSceneId: updated.activeSceneId ?? null,
      scenesRev: updated.scenesRev,
    };
  });
}

/** Свободный `sc_…`: 50 бит энтропии, коллизию проверяем по каталогу. */
async function allocateSceneId(partyId: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = newSceneId();
    const filePath = getPartySceneFile(partyId, id);
    if (!filePath) continue;
    try {
      await fs.access(filePath);
    } catch {
      return id;
    }
  }
  throw new PartySceneError(
    409,
    'quota_exceeded',
    'Could not allocate a scene id.',
  );
}

/** Тело `PATCH`: каждое переданное поле проверяется, отсутствующее — нет. */
function parseScenePatch(
  input: Record<string, unknown>,
  grid: SceneGrid,
): ScenePatch {
  const patch: ScenePatch = {};
  if (input.name !== undefined) {
    patch.name = text(input.name, {
      required: true,
      max: SCENE_LIMITS.nameChars,
      label: 'name',
    });
  }
  if (input.grid !== undefined) patch.grid = normalizeGrid(input.grid);
  if (input.background !== undefined) {
    patch.background = normalizeBackground(input.background);
  }
  if (input.primitives !== undefined) {
    patch.primitives = parsePrimitives(input.primitives, patch.grid ?? grid);
  }
  if (input.tokens !== undefined) {
    patch.tokens = parseTokens(input.tokens, patch.grid ?? grid);
  }
  if (input.folder !== undefined) {
    patch.folder = normalizeFolder(input.folder) ?? null;
  }
  if (input.visibleToPlayers !== undefined) {
    if (typeof input.visibleToPlayers !== 'boolean') {
      invalid('visibleToPlayers must be a boolean');
    }
    patch.visibleToPlayers = input.visibleToPlayers;
  }
  if (input.initiative !== undefined) {
    patch.initiative = normalizeInitiative(input.initiative, null);
  }
  return patch;
}

function parsePrimitives(value: unknown, grid: SceneGrid): ScenePrimitive[] {
  if (!Array.isArray(value)) invalid('primitives must be an array');
  if (value.length > SCENE_LIMITS.primitivesPerScene) {
    invalid(`primitives is longer than ${SCENE_LIMITS.primitivesPerScene}`);
  }
  const ids = new Set<string>();
  const primitives: ScenePrimitive[] = [];
  for (const raw of value) {
    const primitive = normalizePrimitive(raw, grid);
    if (ids.has(primitive.id)) invalid('duplicate primitive id');
    ids.add(primitive.id);
    primitives.push(primitive);
  }
  return primitives;
}

/** Токены на этапе патча: состав стола сверяется финальным разбором. */
function parseTokens(value: unknown, grid: SceneGrid): SceneToken[] {
  if (!Array.isArray(value)) invalid('tokens must be an array');
  if (value.length > SCENE_LIMITS.tokensPerScene) {
    invalid(`tokens is longer than ${SCENE_LIMITS.tokensPerScene}`);
  }
  const ids = new Set<string>();
  const tokens: SceneToken[] = [];
  for (const raw of value) {
    const token = normalizeToken(raw, grid, null, true);
    if (ids.has(token.id)) invalid('duplicate token id');
    ids.add(token.id);
    tokens.push(token);
  }
  return tokens;
}

/** Превратить внутренний сигнал проверки в ответ API `400 invalid_payload`. */
function asPayload<T>(parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof ScenePayloadError) {
      throw new PartySceneError(400, 'invalid_payload', error.message);
    }
    throw error;
  }
}
