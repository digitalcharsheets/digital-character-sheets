/**
 * ─── LANDMARK: SCENE VALIDATION ───────────────────────────────────────────
 * Разбор и нормализация сцены: схема v6, лимиты и патч. Запись строго v6;
 * чтение с диска мягко поднимает v5 (`upgradeSceneV5`), потому что поля v5
 * валидны в v6 и новых полей у старых сцен нет.
 * Вынесено из `scenes.ts`, чтобы сервис (файлы, версии, активная сцена)
 * и валидатор читались и правились раздельно.
 */
import {
  isChapterId,
  isLocationId,
  isMemberId,
  isSafeId,
  isSceneGroupId,
  isSceneId,
  isScenePrimitiveId,
  isSceneTokenId,
} from '@/lib/storage/shared';

import { PartySceneError } from '../errors';
import { SCENE_LIMITS } from '../limits';
import {
  SCENE_SCHEMA_VERSION,
  type SceneBackground,
  type SceneGrid,
  type SceneGridUnit,
  type SceneInitiative,
  type SceneInitiativeEntry,
  type ScenePatch,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
  type SceneToken,
  type SceneTokenKind,
  type SceneTokenSize,
} from '../model';
import {
  invalid,
  isRecord,
  isValidDate,
  ScenePayloadError,
  text,
  toIso,
} from './fields';
import { normalizePathGeometry } from './path';
import { normalizeHoles, normalizePoints } from './points';
import { normalizePortals, parsePortals } from './portals';
import {
  coordinateInRange,
  ellipseOnGrid,
  extentInRange,
  geometryContext,
  numberInRange,
  snappedExtent,
  type GeometryContext,
  type SceneParseOptions,
} from './snap';
import { assertUniqueLinkedPcTokens, normalizeManualVitals } from './tokens';

export { ScenePayloadError, isRecord, text } from './fields';
export type { SceneParseOptions } from './snap';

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
  'path',
]);

const TOKEN_KINDS: ReadonlySet<string> = new Set(['pc', 'npc', 'enemy']);

const UNIT_VALUES: ReadonlySet<string> = new Set(['ft', 'm']);

const BACKGROUNDS: ReadonlySet<string> = new Set([
  'stone-dark',
  'paper',
  'none',
]);

function isIntegerInRange(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

export function normalizeGrid(value: unknown): SceneGrid {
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

export function normalizeBackground(value: unknown): SceneBackground {
  if (typeof value !== 'string' || !BACKGROUNDS.has(value)) {
    invalid('background is not supported');
  }
  return value as SceneBackground;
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

type SceneGeometryPayload = Pick<SceneShapePrimitive, 'kind'> &
  Record<string, unknown>;

function normalizeGeometry(
  value: unknown,
  grid: SceneGrid,
  ctx: GeometryContext,
): SceneGeometryPayload {
  if (!isRecord(value)) invalid('primitive.geometry must be an object');
  if (typeof value.kind !== 'string' || !GEOMETRY_KINDS.has(value.kind)) {
    invalid('primitive.geometry.kind is not supported');
  }
  if (value.kind === 'rect') {
    if (!coordinateInRange(value.x, grid.cols - 0.5, 'x', ctx)) {
      invalid(`rect.x must be snapped inside 0…${grid.cols - 0.5}`);
    }
    if (!coordinateInRange(value.y, grid.rows - 0.5, 'y', ctx)) {
      invalid(`rect.y must be snapped inside 0…${grid.rows - 0.5}`);
    }
    const x = value.x;
    const y = value.y;
    if (!snappedExtent(value.w, grid.cols - x, 'w', ctx)) {
      invalid(`rect.w must be 0.5…${grid.cols - x} with step 0.5`);
    }
    if (!snappedExtent(value.h, grid.rows - y, 'h', ctx)) {
      invalid(`rect.h must be 0.5…${grid.rows - y} with step 0.5`);
    }
    return { kind: 'rect', x, y, w: value.w, h: value.h };
  }
  if (value.kind === 'ellipse') {
    // Центр и радиусы эллипса проверяются вместе по углам рамки: четвертные
    // cx/rx при углах на сетке 0.5 — законная геометрия.
    if (!numberInRange(value.cx, 0, grid.cols)) {
      invalid(`ellipse.cx is outside the grid`);
    }
    if (!numberInRange(value.cy, 0, grid.rows)) {
      invalid(`ellipse.cy is outside the grid`);
    }
    const cx = value.cx;
    const cy = value.cy;
    const maxRx = Math.min(cx, grid.cols - cx) || grid.cols;
    const maxRy = Math.min(cy, grid.rows - cy) || grid.rows;
    if (!extentInRange(value.rx, maxRx)) {
      invalid(`ellipse.rx must be 0.5…${maxRx}`);
    }
    if (!extentInRange(value.ry, maxRy)) {
      invalid(`ellipse.ry must be 0.5…${maxRy}`);
    }
    const rx = value.rx;
    const ry = value.ry;
    if (!ellipseOnGrid(cx, cy, rx, ry, ctx)) {
      invalid('ellipse must be snapped to the 0.5 grid');
    }
    if (cx - rx < 0 || cx + rx > grid.cols) invalid('ellipse exceeds grid');
    if (cy - ry < 0 || cy + ry > grid.rows) invalid('ellipse exceeds grid');
    return { kind: 'ellipse', cx, cy, rx, ry };
  }
  if (value.kind === 'path') {
    return normalizePathGeometry(value, grid, ctx);
  }
  const points = normalizePoints(
    value.points,
    grid,
    ctx,
    value.kind === 'polygon' ? 3 : SCENE_LIMITS.minPointsPerPrimitive,
  );
  if (value.kind === 'polygon' && value.holes !== undefined) {
    const holes = normalizeHoles(value.holes, grid, ctx);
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

/** Группа примитива: `grp_` + 10 Crockford; `undefined` — не в группе. */
function normalizeGroupId(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (!isSceneGroupId(value)) invalid('primitive.groupId is invalid');
  return value;
}

function normalizePrimitive(
  value: unknown,
  grid: SceneGrid,
  ctx: GeometryContext,
): ScenePrimitive {
  if (!isRecord(value)) invalid('primitive must be an object');
  if (!isScenePrimitiveId(value.id)) invalid('primitive id is invalid');
  const opacity = normalizeOpacity(value.opacity);
  const groupId = normalizeGroupId(value.groupId);

  if (value.kind === 'label') {
    if (!coordinateInRange(value.x, grid.cols, 'x', ctx)) {
      invalid(`label.x must be snapped inside 0…${grid.cols}`);
    }
    if (!coordinateInRange(value.y, grid.rows, 'y', ctx)) {
      invalid(`label.y must be snapped inside 0…${grid.rows}`);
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
      ...(groupId === undefined ? {} : { groupId }),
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
  const geometry = normalizeGeometry(value, grid, ctx);
  const primitive = {
    id: value.id,
    role: value.role as ScenePrimitiveRole,
    opacity,
    ...geometry,
    ...(value.dash === true ? { dash: true } : {}),
    ...(value.dashSpacing === undefined
      ? {}
      : { dashSpacing: value.dashSpacing }),
    ...(groupId === undefined ? {} : { groupId }),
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
 * `memberIds: null` — этап патча, когда состав стола ещё не подставлен:
 * проверяется только формат `m_…`. Финальный разбор сверяет участника с
 * составом, поэтому чужой `memberId` на диск не попадёт.
 *
 * `strictMembership: false` — чтение с диска: участник мог выйти из стола, и
 * сцена обязана остаться читаемой. Такая связь отбрасывается в памяти
 * (токен остаётся с подписью), а не превращает весь файл в карантин.
 */
function normalizeToken(
  value: unknown,
  grid: SceneGrid,
  memberIds: ReadonlySet<string> | null,
  strictMembership: boolean,
  ctx: GeometryContext,
): SceneToken {
  if (!isRecord(value)) invalid('token must be an object');
  if (!isSceneTokenId(value.id)) invalid('token id is invalid');
  if (value.groupId !== undefined) {
    invalid('groupId is not allowed for tokens');
  }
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
  if (!coordinateInRange(value.x, maxX, 'x', ctx)) {
    invalid(`token.x must be snapped inside 0…${maxX}`);
  }
  if (!coordinateInRange(value.y, maxY, 'y', ctx)) {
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

/**
 * Строгий разбор одной сцены. Всё, что не прошло проверку, бросает
 * `ScenePayloadError`: для файла это значит «не сцена» (карантин), для тела
 * запроса — `400 invalid_payload`. `options.legacy` пропускает неизменённые
 * значения текущей записи, `options.lenientGeometry` — только чтение с диска.
 */
export function parseSceneValue(
  value: unknown,
  memberIds: ReadonlySet<string> | null,
  strictMembership: boolean,
  options: SceneParseOptions = {},
): SceneRecord {
  const ctx = geometryContext(options);
  if (!isRecord(value)) invalid('scene must be an object');
  if (value.v !== SCENE_SCHEMA_VERSION) {
    invalid('scene version is not supported');
  }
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
    const primitive = normalizePrimitive(raw, grid, ctx);
    if (primitiveIds.has(primitive.id)) invalid('duplicate primitive id');
    primitiveIds.add(primitive.id);
    if (primitive.kind !== 'label') {
      totalPoints += 'points' in primitive ? primitive.points.length : 4;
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
    const token = normalizeToken(raw, grid, memberIds, strictMembership, ctx);
    if (tokenIds.has(token.id)) invalid('duplicate token id');
    tokenIds.add(token.id);
    tokens.push(token);
  }
  // Дубль связанного PC-листа — ошибка записи/PATCH; старые сцены с ним
  // остаются читаемыми с диска (`strictMembership=false`), пока их не правят.
  if (strictMembership) assertUniqueLinkedPcTokens(tokens);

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
  const chapterId = value.chapterId;
  if (chapterId !== undefined && !isChapterId(chapterId)) {
    invalid('scene chapterId is invalid');
  }
  const locationId = value.locationId;
  if (locationId !== undefined && !isLocationId(locationId)) {
    invalid('scene locationId is invalid');
  }
  if (chapterId !== undefined && locationId !== undefined) {
    invalid('scene chapterId and locationId are mutually exclusive');
  }
  if (value.folder !== undefined) {
    invalid('folder is not supported in scene v6');
  }
  const portals = normalizePortals(value.portals, grid, value.id);
  if (portals !== undefined && portals.length > 0 && locationId === undefined) {
    invalid('portals are allowed only for scenes in a location');
  }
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
    ...(chapterId === undefined ? {} : { chapterId }),
    ...(locationId === undefined ? {} : { locationId }),
    ...(portals === undefined || portals.length === 0 ? {} : { portals }),
    ...(initiative === undefined ? {} : { initiative }),
    rev: value.rev,
    createdAt: toIso(value.createdAt),
    updatedAt: toIso(value.updatedAt),
  };
}

/**
 * Мягко поднять сцену v5 до v6: поля v5 валидны в v6, новых полей у старых
 * сцен нет, поэтому достаточно подменить версию и разобрать запись с той же
 * терпимостью к legacy-геометрии, что и чтение с диска. Не-v5 (включая v6)
 * возвращает `null`: это не апгрейд, а обычный разбор.
 */
export function upgradeSceneV5(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
): SceneRecord | null {
  if (!isRecord(value) || value.v !== 5) return null;
  try {
    return parseSceneValue(
      { ...value, v: SCENE_SCHEMA_VERSION },
      memberIds,
      false,
      { lenientGeometry: true },
    );
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}

/**
 * Сцена с диска или `null`; битый файл сцены не роняет список. Принимает
 * текущую v6 и мягко поднимает v5 (старые файлы и portable-бэкапы).
 */
export function normalizeSceneRecord(
  value: unknown,
  memberIds: ReadonlySet<string> = new Set(),
): SceneRecord | null {
  if (isRecord(value) && value.v === 5) {
    return upgradeSceneV5(value, memberIds);
  }
  try {
    return parseSceneValue(value, memberIds, false, { lenientGeometry: true });
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}

export function parseScenePatch(
  input: Record<string, unknown>,
  grid: SceneGrid,
  options: SceneParseOptions = {},
): ScenePatch {
  const ctx = geometryContext({ legacy: options.legacy });
  // PATCH работает в схеме v6: тело без `v` — норма, но явная старая версия
  // не должна молча притворяться текущей.
  if (input.v !== undefined && input.v !== SCENE_SCHEMA_VERSION) {
    invalid('scene version is not supported');
  }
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
    patch.primitives = parsePrimitives(
      input.primitives,
      patch.grid ?? grid,
      ctx,
    );
  }
  if (input.tokens !== undefined) {
    patch.tokens = parseTokens(input.tokens, patch.grid ?? grid, ctx);
  }
  if (input.portals !== undefined) {
    // Пустой массив — явная очистка порталов, а не «поле не передано».
    patch.portals = parsePortals(input.portals, patch.grid ?? grid);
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

function parsePrimitives(
  value: unknown,
  grid: SceneGrid,
  ctx: GeometryContext,
): ScenePrimitive[] {
  if (!Array.isArray(value)) invalid('primitives must be an array');
  if (value.length > SCENE_LIMITS.primitivesPerScene) {
    invalid(`primitives is longer than ${SCENE_LIMITS.primitivesPerScene}`);
  }
  const ids = new Set<string>();
  const primitives: ScenePrimitive[] = [];
  for (const raw of value) {
    const primitive = normalizePrimitive(raw, grid, ctx);
    if (ids.has(primitive.id)) invalid('duplicate primitive id');
    ids.add(primitive.id);
    primitives.push(primitive);
  }
  return primitives;
}

/** Токены на этапе патча: состав стола сверяется финальным разбором. */
function parseTokens(
  value: unknown,
  grid: SceneGrid,
  ctx: GeometryContext,
): SceneToken[] {
  if (!Array.isArray(value)) invalid('tokens must be an array');
  if (value.length > SCENE_LIMITS.tokensPerScene) {
    invalid(`tokens is longer than ${SCENE_LIMITS.tokensPerScene}`);
  }
  const ids = new Set<string>();
  const tokens: SceneToken[] = [];
  for (const raw of value) {
    const token = normalizeToken(raw, grid, null, true, ctx);
    if (ids.has(token.id)) invalid('duplicate token id');
    ids.add(token.id);
    tokens.push(token);
  }
  return tokens;
}

/** Превратить внутренний сигнал проверки в ответ API `400 invalid_payload`. */
export function asPayload<T>(parse: () => T): T {
  try {
    return parse();
  } catch (error) {
    if (error instanceof ScenePayloadError) {
      throw new PartySceneError(400, 'invalid_payload', error.message);
    }
    throw error;
  }
}
