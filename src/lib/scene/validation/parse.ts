/**
 * ─── LANDMARK: SCENE PARSE ────────────────────────────────────────────────
 * Строгий разбор и нормализация сцены и PATCH: схема v11 (плоские группы
 * примитивов и токенов без смешения, `width` у всех фигур), лимиты, матрица
 * фигур (`matrix?`), локальная геометрия v7, фактура сцены (`texture`) и
 * мировые границы холста. Запись и PATCH принимают только v11: ленивое
 * чтение старых версий (v10/v9/v8/v7/v6/v5) живёт в `upgrade.ts`, чтобы этот
 * модуль не зависел от апгрейда и не образовывал цикл с его реэкспортом.
 * Вынесено из `scenes.ts`, чтобы сервис и валидатор читались и правились
 * раздельно.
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
import { countScenePoints, SCENE_LIMITS } from '../limits';
import {
  SCENE_SCHEMA_VERSION,
  type SceneBackground,
  type SceneGrid,
  type SceneGridUnit,
  type SceneLabelPrimitive,
  type ScenePatch,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
  type SceneToken,
  type SceneTokenKind,
  type SceneTokenSize,
} from '../model';
import { SCENE_MATRIX_LIMITS } from '../transform';
import { isClosedShapePrimitive } from '../wall-mode';
import { primitiveWorldCanvasBounds } from '../world-geometry';
import { normalizeArcGeometry, normalizeCurvePathGeometry } from './curves';
import {
  invalid,
  isRecord,
  isValidDate,
  ScenePayloadError,
  text,
  toIso,
} from './fields';
import { normalizeSceneMatrix } from './matrix';
import { curveStrokeWidth } from './path';
import { normalizeHoles, normalizePoints } from './points';
import { normalizePortals, parsePortals } from './portals';
import {
  coordinateInRange,
  ellipseOnGrid,
  extentInRange,
  geometryContext,
  numberInRange,
  snappedExtent,
  tokenCoordinateInRange,
  type GeometryContext,
  type SceneParseOptions,
} from './snap';
import { normalizeTexture } from './texture';
import {
  assertUniqueLinkedPcTokens,
  normalizeInitiative,
  normalizeManualVitals,
} from './tokens';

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
  'arc',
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
    const width = curveStrokeWidth(value.width, 'rect');
    return {
      kind: 'rect',
      x,
      y,
      w: value.w,
      h: value.h,
      ...(width === undefined ? {} : { width }),
    };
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
    const width = curveStrokeWidth(value.width, 'ellipse');
    return {
      kind: 'ellipse',
      cx,
      cy,
      rx,
      ry,
      ...(width === undefined ? {} : { width }),
    };
  }
  if (value.kind === 'arc') {
    return normalizeArcGeometry(value, grid);
  }
  if (value.kind === 'path') {
    return normalizeCurvePathGeometry(value, grid);
  }
  const points = normalizePoints(
    value.points,
    grid,
    ctx,
    value.kind === 'polygon' ? 3 : SCENE_LIMITS.minPointsPerPrimitive,
  );
  const width = curveStrokeWidth(
    value.width,
    value.kind as 'polygon' | 'polyline',
  );
  if (value.kind === 'polygon') {
    if (value.holes !== undefined) {
      const holes = normalizeHoles(value.holes, grid, ctx);
      return {
        kind: 'polygon',
        points,
        holes,
        ...(width === undefined ? {} : { width }),
      };
    }
    return {
      kind: 'polygon',
      points,
      ...(width === undefined ? {} : { width }),
    };
  }
  if (value.holes !== undefined) invalid('holes are allowed for polygons only');
  return {
    kind: 'polyline',
    points,
    ...(width === undefined ? {} : { width }),
  };
}

/**
 * Группа примитива или токена: `grp_` + 10 Crockford; `undefined` — не в
 * группе. `label` различает владельца в сообщении об ошибке.
 */
function normalizeGroupId(
  value: unknown,
  label: 'primitive' | 'token',
): string | undefined {
  if (value === undefined) return undefined;
  if (!isSceneGroupId(value)) invalid(`${label}.groupId is invalid`);
  return value;
}

/**
 * Группы однородны: `groupId` не может одновременно встречаться у примитивов
 * и у токенов. Проверяется по итоговому составу сцены (и по PATCH, когда в
 * нём пришли оба списка), а не по отдельному реестру: состав группы и так
 * выводится из участников.
 */
function assertHomogeneousGroups(
  primitives: readonly ScenePrimitive[],
  tokens: readonly SceneToken[],
): void {
  const primitiveGroups = new Set<string>();
  for (const primitive of primitives) {
    if (primitive.groupId !== undefined) primitiveGroups.add(primitive.groupId);
  }
  for (const token of tokens) {
    if (token.groupId !== undefined && primitiveGroups.has(token.groupId)) {
      invalid('groupId cannot be shared by primitives and tokens');
    }
  }
}

/**
 * Мировые границы холста: при наличии `matrix` мировой AABB фигуры (у метки —
 * только точка якоря, текст может выступать за край) обязан лежать в
 * `[0, cols] × [0, rows]` с допуском 1e-4. Локальные правила v7 остаются
 * своими проверками; identity поля не имеет и сюда не попадает, поэтому
 * старые сцены не меняются. `lenientGeometry` эту проверку не ослабляет.
 */
function assertWorldCanvasBounds(
  primitive: ScenePrimitive,
  grid: SceneGrid,
): void {
  if (primitive.matrix === undefined) return;
  const bounds = primitiveWorldCanvasBounds(primitive);
  const tolerance = SCENE_MATRIX_LIMITS.worldTolerance;
  if (
    bounds.x < -tolerance ||
    bounds.y < -tolerance ||
    bounds.x + bounds.w > grid.cols + tolerance ||
    bounds.y + bounds.h > grid.rows + tolerance
  ) {
    invalid('primitive is outside the scene canvas');
  }
}

function normalizePrimitive(
  value: unknown,
  grid: SceneGrid,
  ctx: GeometryContext,
): ScenePrimitive {
  if (!isRecord(value)) invalid('primitive must be an object');
  if (!isScenePrimitiveId(value.id)) invalid('primitive id is invalid');
  const opacity = normalizeOpacity(value.opacity);
  const groupId = normalizeGroupId(value.groupId, 'primitive');
  // Матрица общая для фигур и меток: identity опускается, остальное
  // округляется и проверяется строго (в том числе при lenientGeometry).
  const matrix = normalizeSceneMatrix(value.matrix);

  if (value.kind === 'label') {
    if (value.wallMode !== undefined) {
      invalid('wallMode is allowed only for closed wall shapes');
    }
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
    const label: SceneLabelPrimitive = {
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
      ...(matrix === undefined ? {} : { matrix }),
    };
    assertWorldCanvasBounds(label, grid);
    return label;
  }

  if (typeof value.role !== 'string' || !SHAPE_ROLES.has(value.role)) {
    invalid('primitive.role is not supported');
  }
  const wallMode = value.wallMode;
  if (wallMode !== undefined && wallMode !== 'line' && wallMode !== 'area') {
    invalid('primitive.wallMode must be line or area');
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
    ...(matrix === undefined ? {} : { matrix }),
  } as SceneShapePrimitive;
  const closedWall = value.role === 'wall' && isClosedShapePrimitive(primitive);
  if (value.wallMode !== undefined && !closedWall) {
    invalid('wallMode is allowed only for closed wall shapes');
  }
  if (closedWall) {
    primitive.wallMode = wallMode === 'line' ? 'line' : 'area';
  }
  if (value.label !== undefined) {
    primitive.label = text(value.label, {
      required: false,
      max: SCENE_LIMITS.labelChars,
      label: 'primitive.label',
    });
  }
  assertWorldCanvasBounds(primitive, grid);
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
  const groupId = normalizeGroupId(value.groupId, 'token');
  if (value.matrix !== undefined) {
    invalid('matrix is not allowed for tokens');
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
  if (!tokenCoordinateInRange(value.x, maxX, 'x', ctx)) {
    invalid(`token.x must be snapped inside 0…${maxX}`);
  }
  if (!tokenCoordinateInRange(value.y, maxY, 'y', ctx)) {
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
    ...(groupId === undefined ? {} : { groupId }),
    ...(manualVitals === undefined ? {} : { manualVitals }),
  };
}

/**
 * Строгий разбор одной сцены. Принимает только текущую схему v11: v10/v9/v8/
 * v7/v6/v5 и прочие версии — ошибка версии (старые читает лениво
 * `normalizeSceneRecord` из `upgrade.ts`). Всё, что не прошло проверку,
 * бросает `ScenePayloadError`:
 * для файла это «не сцена» (карантин), для тела запроса — `400 invalid_payload`.
 * `options.legacy` пропускает неизменённые значения текущей записи,
 * `options.lenientGeometry` — только чтение с диска; матрицу он не ослабляет.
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
  // Фактура обязательна начиная с v9: запись без неё неоднозначна, а
  // подстановка `off` при чтении скрыла бы потерю поля при сохранении.
  const texture = normalizeTexture(value.texture);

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
  for (const raw of value.primitives) {
    const primitive = normalizePrimitive(raw, grid, ctx);
    if (primitiveIds.has(primitive.id)) invalid('duplicate primitive id');
    primitiveIds.add(primitive.id);
    primitives.push(primitive);
  }
  // Бюджет точек — общий helper: им же считают `scenePointCount` и
  // data:upgrade, поэтому сервер и клиент не расходятся в оценке.
  if (countScenePoints(primitives) > SCENE_LIMITS.totalPointsPerScene) {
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
  // Группы однородны: один groupId не может быть и у примитивов, и у токенов.
  assertHomogeneousGroups(primitives, tokens);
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
    invalid('folder is not supported in scene v11');
  }
  // Матрица — свойство геометрии примитива, а не сцены: токены, порталы и
  // сама сцена не трансформируются, поэтому поле здесь явная ошибка, а не
  // тихо отброшенное неизвестное поле.
  if (value.matrix !== undefined) {
    invalid('matrix is not allowed on the scene');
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
    texture,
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

export function parseScenePatch(
  input: Record<string, unknown>,
  grid: SceneGrid,
  options: SceneParseOptions = {},
): ScenePatch {
  const ctx = geometryContext({ legacy: options.legacy });
  // PATCH работает в схеме v11: тело без `v` — норма, но явная другая версия
  // (в том числе v10) не должна молча притворяться текущей.
  if (input.v !== undefined && input.v !== SCENE_SCHEMA_VERSION) {
    invalid('scene version is not supported');
  }
  // Отдельного поля `matrix` в PATCH нет: трансформация живёт только внутри
  // примитивов, которые заменяются целиком.
  if (input.matrix !== undefined) {
    invalid('matrix is not allowed on the scene');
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
  if (input.texture !== undefined) {
    patch.texture = normalizeTexture(input.texture);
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
  // Когда PATCH несёт оба списка, смешение групп видно уже здесь; если
  // пришёл только один — его поймает итоговый разбор объединённой сцены.
  if (patch.primitives !== undefined && patch.tokens !== undefined) {
    assertHomogeneousGroups(patch.primitives, patch.tokens);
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
