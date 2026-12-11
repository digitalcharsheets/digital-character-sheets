import { newScenePrimitiveId, newSceneTokenId } from './ids';
import { SCENE_LIMITS } from './scene-limits';
import type {
  SceneGrid,
  SceneLabelPrimitive,
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
  SceneShapePrimitive,
  SceneToken,
  SceneTokenKind,
} from './scene-types';

/**
 * ─── LANDMARK: SCENE EDITING ──────────────────────────────────────────────
 * Чистые операции редактора сцены: привязка к половине клетки, прямоугольник
 * из протяжки, клэмп при уменьшении сетки, неизменяемые мутации примитивов и
 * токенов, попадание курсора в токен. Модуль без React и DOM, поэтому его
 * проверяет unit-тест, а компонент лишь вызывает эти функции.
 *
 * Правила совпадают с сервером: координаты с шагом 0.5 внутри сетки, токен
 * `size: 2` занимает 2×2 клетки, лимиты — из `SCENE_LIMITS`. Сервер всё равно
 * повторит проверку: редактор не единственная дверь к данным.
 */

/** Шаг привязки: половина клетки. */
export const SCENE_SNAP = 0.5;

/** Привязать значение к сетке 0.5. */
export function snapCell(value: number): number {
  return Math.round(value / SCENE_SNAP) * SCENE_SNAP;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Точка в клетках: привязана к 0.5 и не выходит за сетку. */
export function clampScenePoint(
  point: ScenePoint,
  grid: SceneGrid,
): ScenePoint {
  return {
    x: clamp(snapCell(point.x), 0, grid.cols),
    y: clamp(snapCell(point.y), 0, grid.rows),
  };
}

/**
 * Прямоугольник из протяжки мышью. `null` — протяжка меньше полклетки в
 * любую сторону: случайный клик не должен добавлять невидимую фигуру.
 */
export function rectPoints(
  start: ScenePoint,
  end: ScenePoint,
  grid: SceneGrid,
): ScenePoint[] | null {
  const first = clampScenePoint(start, grid);
  const second = clampScenePoint(end, grid);
  const left = Math.min(first.x, second.x);
  const right = Math.max(first.x, second.x);
  const top = Math.min(first.y, second.y);
  const bottom = Math.max(first.y, second.y);
  if (right - left < SCENE_SNAP || bottom - top < SCENE_SNAP) return null;
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
}

export type ShapeKind = SceneShapePrimitive['type'];

export function makeShape(
  type: ShapeKind,
  points: ScenePoint[],
): SceneShapePrimitive {
  return { id: newScenePrimitiveId(), type, points };
}

export function makeLabel(
  grid: SceneGrid,
  point: ScenePoint,
  text: string,
): SceneLabelPrimitive {
  const snapped = clampScenePoint(point, grid);
  return {
    id: newScenePrimitiveId(),
    type: 'label',
    x: snapped.x,
    y: snapped.y,
    text,
  };
}

export interface MakeTokenOptions {
  kind?: SceneTokenKind;
  label: string;
  size?: 1 | 2;
  visible?: boolean;
  showHp?: boolean;
  memberId?: string;
  characterId?: string;
}

/** Новый токен в точке: левый верхний угол привязан и клэмпнут. */
export function makeToken(
  grid: SceneGrid,
  point: ScenePoint,
  options: MakeTokenOptions,
): SceneToken {
  const size = options.size ?? 1;
  const snapped = clampScenePoint(point, grid);
  return {
    id: newSceneTokenId(),
    kind: options.kind ?? 'enemy',
    ...(options.memberId === undefined ? {} : { memberId: options.memberId }),
    ...(options.characterId === undefined
      ? {}
      : { characterId: options.characterId }),
    label: options.label,
    x: clamp(snapped.x, 0, grid.cols - size),
    y: clamp(snapped.y, 0, grid.rows - size),
    size,
    visible: options.visible ?? true,
    showHp: options.showHp ?? false,
  };
}

/**
 * Привести сцену к новой сетке: контуры и токены не должны остаться за
 * краем. Токен `size: 2` у самого края сдвигается внутрь; подписи — тоже.
 */
export function clampSceneToGrid(scene: SceneRecord): SceneRecord {
  const { grid } = scene;
  const clampPoint = (point: ScenePoint): ScenePoint => ({
    x: clamp(snapCell(point.x), 0, grid.cols),
    y: clamp(snapCell(point.y), 0, grid.rows),
  });
  return {
    ...scene,
    grid,
    primitives: scene.primitives.map((primitive) =>
      primitive.type === 'label'
        ? { ...primitive, ...clampPoint(primitive) }
        : {
            ...primitive,
            points: primitive.points.map((point) => clampPoint(point)),
          },
    ),
    tokens: scene.tokens.map((token) => ({
      ...token,
      ...clampPoint(token),
      x: clamp(snapCell(token.x), 0, grid.cols - token.size),
      y: clamp(snapCell(token.y), 0, grid.rows - token.size),
    })),
  };
}

export function addPrimitive(
  scene: SceneRecord,
  primitive: ScenePrimitive,
): SceneRecord {
  if (scene.primitives.length >= SCENE_LIMITS.primitivesPerScene) return scene;
  return { ...scene, primitives: [...scene.primitives, primitive] };
}

export function updatePrimitive(
  scene: SceneRecord,
  id: string,
  patch: Partial<ScenePrimitive>,
): SceneRecord {
  return {
    ...scene,
    primitives: scene.primitives.map((primitive) =>
      primitive.id === id
        ? ({ ...primitive, ...patch } as ScenePrimitive)
        : primitive,
    ),
  };
}

/** Текст метки: отдельный помощник, чтобы патч не смешивал union-типы. */
export function updateLabelText(
  scene: SceneRecord,
  id: string,
  text: string,
): SceneRecord {
  return {
    ...scene,
    primitives: scene.primitives.map((primitive) =>
      primitive.id === id && primitive.type === 'label'
        ? { ...primitive, text }
        : primitive,
    ),
  };
}

/** Тип контура (пол/стена/дверь/вода/опасность) без смены точек. */
export function updateShapeType(
  scene: SceneRecord,
  id: string,
  type: ShapeKind,
): SceneRecord {
  return {
    ...scene,
    primitives: scene.primitives.map((primitive) =>
      primitive.id === id && primitive.type !== 'label'
        ? { ...primitive, type }
        : primitive,
    ),
  };
}

export function removePrimitive(scene: SceneRecord, id: string): SceneRecord {
  return {
    ...scene,
    primitives: scene.primitives.filter((primitive) => primitive.id !== id),
  };
}

export function addToken(scene: SceneRecord, token: SceneToken): SceneRecord {
  if (scene.tokens.length >= SCENE_LIMITS.tokensPerScene) return scene;
  return { ...scene, tokens: [...scene.tokens, token] };
}

export function updateToken(
  scene: SceneRecord,
  id: string,
  patch: Partial<SceneToken>,
): SceneRecord {
  return {
    ...scene,
    tokens: scene.tokens.map((token) => {
      if (token.id !== id) return token;
      const next: SceneToken = { ...token, ...patch };
      // Смена размера/вида может вынести токен за край: клэмпим здесь, чтобы
      // инспектор не присылал заведомо невалидное состояние.
      const size = next.size;
      return {
        ...next,
        x: clamp(snapCell(next.x), 0, scene.grid.cols - size),
        y: clamp(snapCell(next.y), 0, scene.grid.rows - size),
      };
    }),
  };
}

export function removeToken(scene: SceneRecord, id: string): SceneRecord {
  return { ...scene, tokens: scene.tokens.filter((token) => token.id !== id) };
}

/** Перемещение токена с привязкой и клэмпом в новую точку. */
export function moveToken(
  scene: SceneRecord,
  id: string,
  point: ScenePoint,
): SceneRecord {
  const token = scene.tokens.find((item) => item.id === id);
  if (!token) return scene;
  return updateToken(scene, id, point);
}

/** Верхний токен под точкой (рисуются в порядке массива, сверху — последний). */
export function tokenAtPoint(
  scene: SceneRecord,
  point: ScenePoint,
): SceneToken | null {
  for (let index = scene.tokens.length - 1; index >= 0; index -= 1) {
    const token = scene.tokens[index];
    if (
      point.x >= token.x &&
      point.x <= token.x + token.size &&
      point.y >= token.y &&
      point.y <= token.y + token.size
    ) {
      return token;
    }
  }
  return null;
}

export interface PlaneBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Оценка габаритов подписи: ширина по символам, высота — строка. */
function labelBounds(primitive: SceneLabelPrimitive): PlaneBounds {
  const width = Math.max(1.2, [...primitive.text].length * 0.22 + 0.4);
  const height = 0.6;
  return {
    x: primitive.x - width / 2,
    y: primitive.y - height / 2,
    w: width,
    h: height,
  };
}

/** Габариты примитива в клетках: нужны для выбора и клэмпа перемещения. */
export function primitiveBounds(primitive: ScenePrimitive): PlaneBounds {
  if (primitive.type === 'label') return labelBounds(primitive);
  const xs = primitive.points.map((point) => point.x);
  const ys = primitive.points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    w: Math.max(...xs) - minX,
    h: Math.max(...ys) - minY,
  };
}

/**
 * Попадание курсора в примитив. Для контуров это bbox с допуском: тонкую
 * стену или дверь иначе невозможно выбрать мышью. Токены проверяются
 * отдельно (`tokenAtPoint`) и имеют приоритет.
 */
function primitiveContainsPoint(
  primitive: ScenePrimitive,
  point: ScenePoint,
  tolerance = 0.25,
): boolean {
  const bounds = primitiveBounds(primitive);
  return (
    point.x >= bounds.x - tolerance &&
    point.x <= bounds.x + bounds.w + tolerance &&
    point.y >= bounds.y - tolerance &&
    point.y <= bounds.y + bounds.h + tolerance
  );
}

/** Верхний примитив под точкой (массив рисуется снизу вверх). */
export function primitiveAtPoint(
  scene: SceneRecord,
  point: ScenePoint,
  tolerance = 0.25,
): ScenePrimitive | null {
  for (let index = scene.primitives.length - 1; index >= 0; index -= 1) {
    const primitive = scene.primitives[index];
    if (primitiveContainsPoint(primitive, point, tolerance)) return primitive;
  }
  return null;
}

/** Сдвиг примитива на дельту в клетках (без привязки — её делает вызывающий). */
function translatePrimitive(
  primitive: ScenePrimitive,
  dx: number,
  dy: number,
): ScenePrimitive {
  if (primitive.type === 'label') {
    return { ...primitive, x: primitive.x + dx, y: primitive.y + dy };
  }
  return {
    ...primitive,
    points: primitive.points.map((point) => ({
      x: point.x + dx,
      y: point.y + dy,
    })),
  };
}

/**
 * Переместить примитив внутри сетки: дельта привязана к 0.5, а габариты не
 * выходят за край — перетащенный контур не станет невалидной сценой.
 */
export function movePrimitiveInGrid(
  scene: SceneRecord,
  id: string,
  dx: number,
  dy: number,
): SceneRecord {
  const primitive = scene.primitives.find((item) => item.id === id);
  if (!primitive) return scene;
  const bounds = primitiveBounds(primitive);
  const snappedDx = snapCell(dx);
  const snappedDy = snapCell(dy);
  const limitedDx = clamp(
    snappedDx,
    -bounds.x,
    scene.grid.cols - (bounds.x + bounds.w),
  );
  const limitedDy = clamp(
    snappedDy,
    -bounds.y,
    scene.grid.rows - (bounds.y + bounds.h),
  );
  return {
    ...scene,
    primitives: scene.primitives.map((item) =>
      item.id === id ? translatePrimitive(item, limitedDx, limitedDy) : item,
    ),
  };
}
