import { newScenePrimitiveId, newSceneTokenId } from '@/lib/storage/shared';

import { distanceToSegment, pointInPolygon } from '../geometry';
import { countScenePoints, SCENE_LIMITS } from '../limits';
import type {
  SceneGrid,
  SceneInitiative,
  SceneInitiativeEntry,
  SceneLabelPrimitive,
  ScenePoint,
  ScenePrimitive,
  ScenePrimitiveRole,
  SceneRecord,
  SceneShapePrimitive,
  SceneToken,
  SceneTokenKind,
  SceneTokenSize,
} from '../model';
import { flatTokenOrder } from '../occlusion';
import {
  activeSceneMatrix,
  clampMatrixPrimitiveToGrid,
  labelLocalBounds,
  primitiveWorldBounds,
  primitiveWorldContainsPoint,
  primitiveWorldMoveBounds,
  translateMatrixPrimitive,
} from '../world-geometry';
import {
  curvePrimitiveBounds,
  curvePrimitiveContainsPoint,
  curvePrimitiveMoveBounds,
  fitCurvePrimitiveToGrid,
  translateCurvePrimitive,
  type PlaneBounds,
} from './curve-edit';
import { SCENE_SNAP, snapCell, snapShiftIntoRange } from './grid';
import { pruneSingletonGroups } from './group-membership';
import { labelStyle, type LabelStyleOptions } from './label-style';

/**
 * ─── LANDMARK: SCENE EDITING ──────────────────────────────────────────────
 * Чистые операции редактора сцены (схема v8): привязка к половине клетки,
 * создание фигур из протяжки, клэмп при уменьшении сетки, неизменяемые
 * мутации, попадание курсора. Модуль без React и DOM, поэтому его проверяет
 * unit-тест, а компонент лишь вызывает функции.
 *
 * Примитив с активной `matrix` живёт в мире: габариты, move bounds и
 * попадание считает `world-geometry.ts`, сдвиг меняет `e`/`f` матрицы, а
 * локальная геометрия остаётся авторской. Без матрицы работает прежний
 * локальный путь — identity-сцены ведут себя как в v7.
 *
 * Правила совпадают с сервером: координаты с шагом 0.5 внутри сетки, токен
 * `size: 3` занимает 3×3 клетки, прозрачность 0.05…1, лимиты из
 * `SCENE_LIMITS`. Сервер всё равно повторит проверку.
 */

export { SCENE_SNAP, snapCell } from './grid';
export type { PlaneBounds } from './curve-edit';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampScenePoint(
  point: ScenePoint,
  grid: SceneGrid,
): ScenePoint {
  return {
    x: clamp(snapCell(point.x), 0, grid.cols),
    y: clamp(snapCell(point.y), 0, grid.rows),
  };
}

function rectFromPoints(
  start: ScenePoint,
  end: ScenePoint,
  grid: SceneGrid,
): { x: number; y: number; w: number; h: number } | null {
  const first = clampScenePoint(start, grid);
  const second = clampScenePoint(end, grid);
  const x = Math.min(first.x, second.x);
  const y = Math.min(first.y, second.y);
  const w = Math.abs(first.x - second.x);
  const h = Math.abs(first.y - second.y);
  if (w < SCENE_SNAP || h < SCENE_SNAP) return null;
  return { x, y, w, h };
}

/** Прямоугольник из протяжки; `null` — протяжка меньше полклетки. */
export function makeRect(
  grid: SceneGrid,
  start: ScenePoint,
  end: ScenePoint,
  role: ScenePrimitiveRole,
): SceneShapePrimitive | null {
  const geometry = rectFromPoints(start, end, grid);
  if (!geometry) return null;
  return {
    id: newScenePrimitiveId(),
    kind: 'rect',
    role,
    opacity: 1,
    ...geometry,
  };
}

/** Эллипс из протяжки: центр — середина рамки, радиусы — полуоси. */
export function makeEllipse(
  grid: SceneGrid,
  start: ScenePoint,
  end: ScenePoint,
  role: ScenePrimitiveRole,
): SceneShapePrimitive | null {
  const geometry = rectFromPoints(start, end, grid);
  // Сервер требует rx/ry >= 0.5 клетки, то есть диаметр от одной клетки:
  // протяжка 0.5×0.5 проходила редактор, но не сохранялась.
  if (!geometry || geometry.w < 1 || geometry.h < 1) return null;
  return {
    id: newScenePrimitiveId(),
    kind: 'ellipse',
    role,
    opacity: 1,
    cx: geometry.x + geometry.w / 2,
    cy: geometry.y + geometry.h / 2,
    rx: geometry.w / 2,
    ry: geometry.h / 2,
  };
}

export function makePolygon(
  points: ScenePoint[],
  role: ScenePrimitiveRole,
): SceneShapePrimitive {
  return {
    id: newScenePrimitiveId(),
    kind: 'polygon',
    role,
    opacity: 1,
    points: points.map((point) => ({ ...point })),
  };
}

export function makePolyline(
  points: ScenePoint[],
  role: ScenePrimitiveRole,
): SceneShapePrimitive {
  return {
    id: newScenePrimitiveId(),
    kind: 'polyline',
    role,
    opacity: 1,
    points: points.map((point) => ({ ...point })),
  };
}

export function makeLabel(
  grid: SceneGrid,
  point: ScenePoint,
  text: string,
  options: LabelStyleOptions = {},
): SceneLabelPrimitive {
  const snapped = clampScenePoint(point, grid);
  return {
    id: newScenePrimitiveId(),
    kind: 'label',
    x: snapped.x,
    y: snapped.y,
    text,
    ...labelStyle(options.size, options.opacity),
  };
}

export interface MakeTokenOptions {
  kind?: SceneTokenKind;
  label: string;
  size?: SceneTokenSize;
  visible?: boolean;
  showHp?: boolean;
  memberId?: string;
  characterId?: string;
}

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

function pointsBounds(points: ScenePoint[]): PlaneBounds {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    w: Math.max(...xs) - minX,
    h: Math.max(...ys) - minY,
  };
}

export function primitiveBounds(primitive: ScenePrimitive): PlaneBounds {
  if (activeSceneMatrix(primitive)) return primitiveWorldBounds(primitive);
  if (primitive.kind === 'label') return labelLocalBounds(primitive);
  if (primitive.kind === 'rect') {
    return {
      x: primitive.x,
      y: primitive.y,
      w: primitive.w,
      h: primitive.h,
    };
  }
  if (primitive.kind === 'ellipse') {
    return {
      x: primitive.cx - primitive.rx,
      y: primitive.cy - primitive.ry,
      w: primitive.rx * 2,
      h: primitive.ry * 2,
    };
  }
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    return curvePrimitiveBounds(primitive);
  }
  return pointsBounds(primitive.points);
}

/**
 * Габариты для перемещения и дубликата: у метки ограничиваем только её точку.
 * Текст метки может выходить за карту и у допустимой сцены, а привязка к
 * текстовым габаритам давала сдвиги не по сетке и уводила точку за край.
 * У `arc`/v7 `path` это шире габаритов отрисовки: учитывается полный эллипс
 * дуги, который валидация требует держать в сетке (см. `curve-edit.ts`).
 */
export function primitiveMoveBounds(primitive: ScenePrimitive): PlaneBounds {
  if (activeSceneMatrix(primitive)) return primitiveWorldMoveBounds(primitive);
  if (primitive.kind === 'label') {
    return { x: primitive.x, y: primitive.y, w: 0, h: 0 };
  }
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    return curvePrimitiveMoveBounds(primitive);
  }
  return primitiveBounds(primitive);
}

/**
 * Попадание курсора в примитив. Для заливок — по геометрии, для линий —
 * по расстоянию до сегмента (иначе линию нельзя выбрать мышью).
 */
export function primitiveContainsPoint(
  primitive: ScenePrimitive,
  point: ScenePoint,
  tolerance = 0.25,
): boolean {
  if (activeSceneMatrix(primitive)) {
    return primitiveWorldContainsPoint(primitive, point, tolerance);
  }
  if (primitive.kind === 'label') {
    const bounds = labelLocalBounds(primitive);
    return (
      point.x >= bounds.x - tolerance &&
      point.x <= bounds.x + bounds.w + tolerance &&
      point.y >= bounds.y - tolerance &&
      point.y <= bounds.y + bounds.h + tolerance
    );
  }
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    return curvePrimitiveContainsPoint(primitive, point, tolerance);
  }
  if (primitive.kind === 'rect') {
    const bounds = primitiveBounds(primitive);
    return (
      point.x >= bounds.x - tolerance &&
      point.x <= bounds.x + bounds.w + tolerance &&
      point.y >= bounds.y - tolerance &&
      point.y <= bounds.y + bounds.h + tolerance
    );
  }
  if (primitive.kind === 'ellipse') {
    const dx = (point.x - primitive.cx) / (primitive.rx + tolerance);
    const dy = (point.y - primitive.cy) / (primitive.ry + tolerance);
    return dx * dx + dy * dy <= 1;
  }
  if (primitive.kind === 'polygon') {
    const inHole = (primitive.holes ?? []).some((hole) =>
      pointInPolygon(point, hole),
    );
    if (!inHole && pointInPolygon(point, primitive.points)) return true;
    const bounds = pointsBounds(primitive.points);
    return (
      point.x >= bounds.x - tolerance &&
      point.x <= bounds.x + bounds.w + tolerance &&
      point.y >= bounds.y - tolerance &&
      point.y <= bounds.y + bounds.h + tolerance &&
      primitive.points.some((segment, index) => {
        const next = primitive.points[(index + 1) % primitive.points.length];
        return distanceToSegment(point, segment, next) <= tolerance;
      })
    );
  }
  // polyline
  for (let index = 1; index < primitive.points.length; index += 1) {
    if (
      distanceToSegment(
        point,
        primitive.points[index - 1],
        primitive.points[index],
      ) <= tolerance
    ) {
      return true;
    }
  }
  return false;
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

export function translatePrimitive(
  primitive: ScenePrimitive,
  dx: number,
  dy: number,
): ScenePrimitive {
  // Мировой сдвиг матричной фигуры — это перенос `e`/`f`, локальная
  // геометрия и сетка 0.5 для неё не меняются.
  const matrix = activeSceneMatrix(primitive);
  if (matrix) return translateMatrixPrimitive(primitive, matrix, dx, dy);
  if (primitive.kind === 'label') {
    return { ...primitive, x: primitive.x + dx, y: primitive.y + dy };
  }
  if (primitive.kind === 'rect') {
    return { ...primitive, x: primitive.x + dx, y: primitive.y + dy };
  }
  if (primitive.kind === 'ellipse') {
    return { ...primitive, cx: primitive.cx + dx, cy: primitive.cy + dy };
  }
  if (primitive.kind === 'arc' || primitive.kind === 'path') {
    return translateCurvePrimitive(primitive, dx, dy);
  }
  return {
    ...primitive,
    points: primitive.points.map((point) => ({
      x: point.x + dx,
      y: point.y + dy,
    })),
    ...(primitive.kind === 'polygon' && primitive.holes
      ? {
          holes: primitive.holes.map((ring) =>
            ring.map((point) => ({ x: point.x + dx, y: point.y + dy })),
          ),
        }
      : {}),
  };
}

/** Привести сцену к новой сетке: фигуры и токены не остаются за краем. */
export function clampSceneToGrid(scene: SceneRecord): SceneRecord {
  const { grid } = scene;
  const clampPoint = (point: ScenePoint): ScenePoint => ({
    x: clamp(snapCell(point.x), 0, grid.cols),
    y: clamp(snapCell(point.y), 0, grid.rows),
  });
  return {
    ...scene,
    primitives: scene.primitives.map((primitive) => {
      // Матричную фигуру не снапим и не режем локально: сдвигаем её мир
      // (e/f матрицы) по мировым move bounds, иначе образ ушёл бы за холст.
      if (activeSceneMatrix(primitive)) {
        return clampMatrixPrimitiveToGrid(primitive, grid);
      }
      if (primitive.kind === 'label') {
        return { ...primitive, ...clampPoint(primitive) };
      }
      if (primitive.kind === 'rect') {
        const x = clamp(snapCell(primitive.x), 0, grid.cols - SCENE_SNAP);
        const y = clamp(snapCell(primitive.y), 0, grid.rows - SCENE_SNAP);
        return {
          ...primitive,
          x,
          y,
          w: clamp(snapCell(primitive.w), SCENE_SNAP, grid.cols - x),
          h: clamp(snapCell(primitive.h), SCENE_SNAP, grid.rows - y),
        };
      }
      if (primitive.kind === 'ellipse') {
        const rx = clamp(snapCell(primitive.rx), SCENE_SNAP, grid.cols / 2);
        const ry = clamp(snapCell(primitive.ry), SCENE_SNAP, grid.rows / 2);
        return {
          ...primitive,
          rx,
          ry,
          cx: clamp(snapCell(primitive.cx), rx, grid.cols - rx),
          cy: clamp(snapCell(primitive.cy), ry, grid.rows - ry),
        };
      }
      if (primitive.kind === 'arc' || primitive.kind === 'path') {
        return fitCurvePrimitiveToGrid(primitive, grid);
      }
      return {
        ...primitive,
        points: primitive.points.map(clampPoint),
        ...(primitive.kind === 'polygon' && primitive.holes
          ? { holes: primitive.holes.map((ring) => ring.map(clampPoint)) }
          : {}),
      };
    }),
    tokens: scene.tokens.map((token) => ({
      ...token,
      x: clamp(snapCell(token.x), 0, grid.cols - token.size),
      y: clamp(snapCell(token.y), 0, grid.rows - token.size),
    })),
  };
}

/**
 * Бюджет точек сцены: тот же расчёт, что у серверной валидации (`limits.ts`),
 * включая `arc` = 1 и формулу v7 `path` (якоря + 2×A; контрольные `C` не
 * считаются). Иначе редактор и сервер разошлись бы в оценке лимита 600.
 */
export function scenePointCount(scene: SceneRecord): number {
  return countScenePoints(scene.primitives);
}

/** Укладывается ли сцена в серверные лимиты (для статуса и кнопки «Сохранить»). */
export function sceneWithinLimits(scene: SceneRecord): boolean {
  return (
    scene.primitives.length <= SCENE_LIMITS.primitivesPerScene &&
    scene.tokens.length <= SCENE_LIMITS.tokensPerScene &&
    scenePointCount(scene) <= SCENE_LIMITS.totalPointsPerScene
  );
}

/** Очистить карту: фигуры и метки, не трогая токены, инициативу и сцену. */
export function clearScenePrimitives(scene: SceneRecord): SceneRecord {
  return { ...scene, primitives: [] };
}

export function initiativeEntries(scene: SceneRecord): SceneInitiativeEntry[] {
  return [...(scene.initiative?.entries ?? [])].sort(
    (left, right) =>
      right.value - left.value ||
      scene.tokens.findIndex((token) => token.id === left.tokenId) -
        scene.tokens.findIndex((token) => token.id === right.tokenId),
  );
}

function withInitiative(
  scene: SceneRecord,
  updater: (initiative: SceneInitiative) => SceneInitiative,
): SceneRecord {
  const base: SceneInitiative = scene.initiative ?? {
    enabled: true,
    round: 1,
    turnTokenId: null,
    entries: [],
  };
  return { ...scene, initiative: updater(base) };
}

/** Включить/выключить инициативу сцены; при первом включении — видимые токены. */
export function enableSceneInitiative(
  scene: SceneRecord,
  enabled: boolean,
): SceneRecord {
  return withInitiative(scene, (current) => {
    if (!enabled) return { ...current, enabled: false };
    if (current.entries.length > 0) return { ...current, enabled: true };
    const visible = scene.tokens.filter((token) => token.visible);
    return {
      enabled: true,
      round: current.round,
      turnTokenId: current.turnTokenId ?? visible[0]?.id ?? null,
      entries: visible.map((token) => ({ tokenId: token.id, value: 0 })),
    };
  });
}

export function updateInitiativeEntry(
  scene: SceneRecord,
  tokenId: string,
  value: number,
): SceneRecord {
  const clamped = Math.min(999, Math.max(-999, Math.round(value)));
  return withInitiative(scene, (current) => ({
    ...current,
    entries: current.entries.map((entry) =>
      entry.tokenId === tokenId ? { ...entry, value: clamped } : entry,
    ),
  }));
}

export function addInitiativeEntry(
  scene: SceneRecord,
  tokenId: string,
): SceneRecord {
  if (!scene.tokens.some((token) => token.id === tokenId)) return scene;
  return withInitiative(scene, (current) =>
    current.entries.some((entry) => entry.tokenId === tokenId)
      ? current
      : {
          ...current,
          enabled: true,
          entries: [...current.entries, { tokenId, value: 0 }],
        },
  );
}

export function removeInitiativeEntry(
  scene: SceneRecord,
  tokenId: string,
): SceneRecord {
  return withInitiative(scene, (current) => ({
    ...current,
    entries: current.entries.filter((entry) => entry.tokenId !== tokenId),
    turnTokenId: current.turnTokenId === tokenId ? null : current.turnTokenId,
  }));
}

export function setInitiativeTurn(
  scene: SceneRecord,
  tokenId: string | null,
): SceneRecord {
  return withInitiative(scene, (current) => {
    const exists = current.entries.some((entry) => entry.tokenId === tokenId);
    return {
      ...current,
      turnTokenId: tokenId !== null && exists ? tokenId : null,
    };
  });
}

/**
 * Шаг хода по отсортированному списку. Вперёд с последнего — новый раунд;
 * назад с первого — предыдущий раунд (не ниже первого).
 */
export function advanceInitiative(
  scene: SceneRecord,
  direction: 1 | -1,
): SceneRecord {
  return withInitiative(scene, (current) => {
    const sorted = initiativeEntries(scene);
    if (sorted.length === 0) return current;
    const index = sorted.findIndex(
      (entry) => entry.tokenId === current.turnTokenId,
    );
    let round = current.round;
    let nextIndex: number;
    if (index < 0) {
      nextIndex = direction > 0 ? 0 : sorted.length - 1;
    } else if (direction > 0) {
      nextIndex = index + 1;
      if (nextIndex >= sorted.length) {
        nextIndex = 0;
        // Сервер принимает раунд только до 999: шаг с последнего не должен
        // делать сцену несохраняемой.
        round = Math.min(999, round + 1);
      }
    } else {
      nextIndex = index - 1;
      if (nextIndex < 0) {
        nextIndex = sorted.length - 1;
        round = Math.max(1, round - 1);
      }
    }
    return {
      ...current,
      round,
      turnTokenId: sorted[nextIndex]?.tokenId ?? null,
    };
  });
}

export function setInitiativeRound(
  scene: SceneRecord,
  round: number,
): SceneRecord {
  const clamped = Math.min(999, Math.max(1, Math.round(round)));
  return withInitiative(scene, (current) => ({ ...current, round: clamped }));
}

export function resetInitiativeRound(scene: SceneRecord): SceneRecord {
  return withInitiative(scene, (current) => ({ ...current, round: 1 }));
}

export function addPrimitive(
  scene: SceneRecord,
  primitive: ScenePrimitive,
): SceneRecord {
  if (scene.primitives.length >= SCENE_LIMITS.primitivesPerScene) return scene;
  return { ...scene, primitives: [...scene.primitives, primitive] };
}

/**
 * Толщина линии в клетках: 0.1…2, шаг 0.05. У v7 `path` толщина допустима
 * для любого контура (замкнутая стена/дверь рисуется обводкой, заливка её
 * игнорирует), у `arc` — только у открытой дуги: закрытой толщина запрещена
 * моделью.
 */
export function updatePolylineWidth(
  scene: SceneRecord,
  id: string,
  width: number,
): SceneRecord {
  const clamped = clamp(
    Math.round(width * 20) / 20,
    SCENE_LIMITS.strokeWidthMin,
    SCENE_LIMITS.strokeWidthMax,
  );
  return updatePrimitiveById(scene, id, (primitive) =>
    primitive.kind === 'polyline' ||
    primitive.kind === 'path' ||
    (primitive.kind === 'arc' && !primitive.closed)
      ? { ...primitive, width: clamped }
      : primitive,
  );
}

/**
 * Ручные виталии токена без листа. Инспектор правит их по одному полю, поэтому
 * хелпер сам держит инвариант `0 ≤ current ≤ max ≤ 9999` и целые числа.
 */
export function updateTokenManualVitals(
  scene: SceneRecord,
  id: string,
  patch: { current?: number; max?: number },
): SceneRecord {
  const token = scene.tokens.find((item) => item.id === id);
  if (!token) return scene;
  const base = token.manualVitals ?? { current: 0, max: 1 };
  const max = clamp(
    Math.round(patch.max ?? base.max),
    1,
    SCENE_LIMITS.manualVitalsMax,
  );
  const current = clamp(Math.round(patch.current ?? base.current), 0, max);
  return {
    ...scene,
    tokens: scene.tokens.map((item) =>
      item.id === id ? { ...item, manualVitals: { current, max } } : item,
    ),
  };
}

export function removePrimitive(scene: SceneRecord, id: string): SceneRecord {
  const primitives = scene.primitives.filter(
    (primitive) => primitive.id !== id,
  );
  // Удаление участника группы не должно оставлять группу из одного: иначе
  // в сцене остаётся невидимый «групповой» остаток, который UI показывает
  // как группу.
  return pruneSingletonGroups({ ...scene, primitives });
}

/**
 * Поднять/опустить группу фигур, сохраняя их взаимный порядок. Один шаг —
 * обмен с ближайшим невыделенным соседом; так группа не «схлопывается» и не
 * перескакивает через чужие фигуры.
 */
export function reorderPrimitives(
  scene: SceneRecord,
  ids: string[],
  direction: 'forward' | 'backward',
): SceneRecord {
  const selected = new Set(ids);
  if (selected.size === 0) return scene;
  const primitives = [...scene.primitives];
  if (direction === 'forward') {
    for (let index = primitives.length - 2; index >= 0; index -= 1) {
      if (
        selected.has(primitives[index].id) &&
        !selected.has(primitives[index + 1].id)
      ) {
        [primitives[index], primitives[index + 1]] = [
          primitives[index + 1],
          primitives[index],
        ];
      }
    }
  } else {
    for (let index = 1; index < primitives.length; index += 1) {
      if (
        selected.has(primitives[index].id) &&
        !selected.has(primitives[index - 1].id)
      ) {
        [primitives[index], primitives[index - 1]] = [
          primitives[index - 1],
          primitives[index],
        ];
      }
    }
  }
  return { ...scene, primitives };
}

/** Поднять/опустить примитив в массиве (порядок = z-order). */
export function reorderPrimitive(
  scene: SceneRecord,
  id: string,
  direction: 'forward' | 'backward',
): SceneRecord {
  const index = scene.primitives.findIndex((primitive) => primitive.id === id);
  if (index < 0) return scene;
  const target = direction === 'forward' ? index + 1 : index - 1;
  if (target < 0 || target >= scene.primitives.length) return scene;
  const primitives = [...scene.primitives];
  [primitives[index], primitives[target]] = [
    primitives[target],
    primitives[index],
  ];
  return { ...scene, primitives };
}

function updatePrimitiveById(
  scene: SceneRecord,
  id: string,
  updater: (primitive: ScenePrimitive) => ScenePrimitive,
): SceneRecord {
  return {
    ...scene,
    primitives: scene.primitives.map((primitive) =>
      primitive.id === id ? updater(primitive) : primitive,
    ),
  };
}

/** Масштаб текста метки: 0.5…3 (шаг не ограничен, округляем до сотых). */
/** Включить/выключить пунктирный контур у любой фигуры. */
export function updateShapeDash(
  scene: SceneRecord,
  id: string,
  dash: boolean,
): SceneRecord {
  return updatePrimitiveById(scene, id, (primitive) =>
    'role' in primitive
      ? { ...primitive, ...(dash ? { dash: true } : { dash: undefined }) }
      : primitive,
  );
}

/** Интервал пунктира в толщинах линии: 1…10. */
export function updateShapeDashSpacing(
  scene: SceneRecord,
  id: string,
  spacing: number,
): SceneRecord {
  const clamped = clamp(
    Math.round(spacing * 10) / 10,
    SCENE_LIMITS.dashSpacingMin,
    SCENE_LIMITS.dashSpacingMax,
  );
  return updatePrimitiveById(scene, id, (primitive) =>
    'role' in primitive ? { ...primitive, dashSpacing: clamped } : primitive,
  );
}

export function updateLabelSize(
  scene: SceneRecord,
  id: string,
  size: number,
): SceneRecord {
  const clamped = clamp(
    Math.round(size * 100) / 100,
    SCENE_LIMITS.labelSizeMin,
    SCENE_LIMITS.labelSizeMax,
  );
  return updatePrimitiveById(scene, id, (primitive) =>
    primitive.kind === 'label' ? { ...primitive, size: clamped } : primitive,
  );
}

export function updateLabelText(
  scene: SceneRecord,
  id: string,
  text: string,
): SceneRecord {
  return updatePrimitiveById(scene, id, (primitive) =>
    primitive.kind === 'label' ? { ...primitive, text } : primitive,
  );
}

export function updateShapeRole(
  scene: SceneRecord,
  id: string,
  role: ScenePrimitiveRole,
): SceneRecord {
  return updatePrimitiveById(scene, id, (primitive) =>
    primitive.kind === 'label' ? primitive : { ...primitive, role },
  );
}

export function updateShapeLabel(
  scene: SceneRecord,
  id: string,
  label: string,
): SceneRecord {
  return updatePrimitiveById(scene, id, (primitive) =>
    primitive.kind === 'label'
      ? primitive
      : { ...primitive, label: label.trim() === '' ? undefined : label },
  );
}

export function updateShapeOpacity(
  scene: SceneRecord,
  id: string,
  opacity: number,
): SceneRecord {
  // Нечисловой ввод не должен записывать NaN в документ: сервер такое не
  // примет, а `clamp` с NaN возвращает NaN. Как и у токена, берём максимум.
  const raw = Number.isFinite(opacity) ? opacity : SCENE_LIMITS.opacityMax;
  const value = clamp(raw, SCENE_LIMITS.opacityMin, SCENE_LIMITS.opacityMax);
  return updatePrimitiveById(scene, id, (primitive) => ({
    ...primitive,
    opacity: value,
  }));
}

/** Геометрия прямоугольника/эллипса из инспектора: клэмп в сетку. */
export function updateShapeGeometry(
  scene: SceneRecord,
  id: string,
  patch: Partial<{
    x: number;
    y: number;
    w: number;
    h: number;
    cx: number;
    cy: number;
    rx: number;
    ry: number;
  }>,
): SceneRecord {
  const primitive = scene.primitives.find((item) => item.id === id);
  if (!primitive || primitive.kind === 'label') return scene;
  if (primitive.kind === 'rect') {
    const x = clamp(
      snapCell(patch.x ?? primitive.x),
      0,
      scene.grid.cols - SCENE_SNAP,
    );
    const y = clamp(
      snapCell(patch.y ?? primitive.y),
      0,
      scene.grid.rows - SCENE_SNAP,
    );
    return updatePrimitiveById(scene, id, (item) =>
      item.kind === 'rect'
        ? {
            ...item,
            x,
            y,
            w: clamp(
              snapCell(patch.w ?? item.w),
              SCENE_SNAP,
              scene.grid.cols - x,
            ),
            h: clamp(
              snapCell(patch.h ?? item.h),
              SCENE_SNAP,
              scene.grid.rows - y,
            ),
          }
        : item,
    );
  }
  if (primitive.kind === 'ellipse') {
    const rx = clamp(
      snapCell(patch.rx ?? primitive.rx),
      SCENE_SNAP,
      scene.grid.cols / 2,
    );
    const ry = clamp(
      snapCell(patch.ry ?? primitive.ry),
      SCENE_SNAP,
      scene.grid.rows / 2,
    );
    return updatePrimitiveById(scene, id, (item) =>
      item.kind === 'ellipse'
        ? {
            ...item,
            rx,
            ry,
            cx: clamp(snapCell(patch.cx ?? item.cx), rx, scene.grid.cols - rx),
            cy: clamp(snapCell(patch.cy ?? item.cy), ry, scene.grid.rows - ry),
          }
        : item,
    );
  }
  return scene;
}

/** Поднять/опустить токен в массиве отрисовки. */
export function reorderToken(
  scene: SceneRecord,
  id: string,
  direction: 'forward' | 'backward',
): SceneRecord {
  const index = scene.tokens.findIndex((token) => token.id === id);
  if (index < 0) return scene;
  const target = direction === 'forward' ? index + 1 : index - 1;
  if (target < 0 || target >= scene.tokens.length) return scene;
  const tokens = [...scene.tokens];
  [tokens[index], tokens[target]] = [tokens[target], tokens[index]];
  return { ...scene, tokens };
}

export function addToken(scene: SceneRecord, token: SceneToken): SceneRecord {
  if (scene.tokens.length >= SCENE_LIMITS.tokensPerScene) return scene;
  return { ...scene, tokens: [...scene.tokens, token] };
}

/**
 * Связать токен с листом. `memberId` хранится только у PC: у NPC/врагов
 * сервер разрешает только `characterId`, иначе PATCH отклоняется
 * (`memberId is allowed for pc tokens only`). Раньше инспектор ставил
 * `memberId` всем видам — сцена с привязанным врагом не сохранялась.
 */
export function linkTokenToSheet(
  scene: SceneRecord,
  tokenId: string,
  link: {
    kind: SceneTokenKind;
    memberId?: string;
    characterId?: string;
    characterName?: string;
  },
): SceneRecord {
  if (link.characterId === undefined) {
    return updateToken(scene, tokenId, {
      memberId: undefined,
      characterId: undefined,
    });
  }
  return updateToken(scene, tokenId, {
    // При смене вида связь с участником снимается: memberId допустим только
    // у PC, иначе PATCH отклоняется.
    ...(link.kind === 'pc'
      ? link.memberId === undefined
        ? {}
        : { memberId: link.memberId }
      : { memberId: undefined }),
    characterId: link.characterId,
    ...(link.characterName === undefined ? {} : { label: link.characterName }),
  });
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
      // `undefined` в патче означает «отвязать»: JSON его всё равно выбросит,
      // но в состоянии редактора поле не должно оставаться.
      if (next.memberId === undefined) delete next.memberId;
      // memberId сервер принимает только у PC: после смены вида старый
      // владелец иначе остался бы в токене и PATCH упал бы с 400.
      if (next.kind !== 'pc') delete next.memberId;
      if (next.characterId === undefined) delete next.characterId;
      if (next.manualVitals === undefined) delete next.manualVitals;
      if (next.opacity !== undefined) {
        const raw = Number.isFinite(next.opacity)
          ? next.opacity
          : SCENE_LIMITS.opacityMax;
        next.opacity = clamp(
          raw,
          SCENE_LIMITS.opacityMin,
          SCENE_LIMITS.opacityMax,
        );
      }
      const size = next.size;
      return {
        ...next,
        x: clamp(snapCell(next.x), 0, scene.grid.cols - size),
        y: clamp(snapCell(next.y), 0, scene.grid.rows - size),
      };
    }),
  };
}

/**
 * Удалить один или несколько токенов, не оставляя инициативу со ссылками на
 * них: строка с исчезнувшим токеном или текущий ход на нём делают сцену
 * невалидной при следующем сохранении (`initiative entry references an
 * unknown token`), и PATCH отвечает 400. Поэтому записи инициативы и
 * `turnTokenId` очищаются здесь же; сам трекер (enabled/round) сохраняем.
 */
export function removeTokens(
  scene: SceneRecord,
  ids: readonly string[],
): SceneRecord {
  const removed = new Set(ids);
  const tokens = scene.tokens.filter((token) => !removed.has(token.id));
  if (!scene.initiative) return { ...scene, tokens };
  const entries = scene.initiative.entries.filter(
    (entry) => !removed.has(entry.tokenId),
  );
  const turnTokenId =
    scene.initiative.turnTokenId !== null &&
    removed.has(scene.initiative.turnTokenId)
      ? null
      : scene.initiative.turnTokenId;
  return {
    ...scene,
    tokens,
    initiative: { ...scene.initiative, entries, turnTokenId },
  };
}

export function removeToken(scene: SceneRecord, id: string): SceneRecord {
  return removeTokens(scene, [id]);
}

export function moveToken(
  scene: SceneRecord,
  id: string,
  point: ScenePoint,
): SceneRecord {
  const token = scene.tokens.find((item) => item.id === id);
  if (!token) return scene;
  return updateToken(scene, id, point);
}

/**
 * Все токены под точкой в порядке «сверху вниз» (top-first) для flat:
 * обратный порядок отрисовки (база `y+size`, затем `x+size/2`, затем id).
 * Края включительно — как у `tokenAtPoint`, иначе клик по крайнему пикселю
 * проваливался бы в пустое место.
 */
export function tokensAtPoint(
  scene: SceneRecord,
  point: ScenePoint,
): SceneToken[] {
  return flatTokenOrder(
    scene.tokens.filter(
      (token) =>
        point.x >= token.x &&
        point.x <= token.x + token.size &&
        point.y >= token.y &&
        point.y <= token.y + token.size,
    ),
  ).reverse();
}

/** Верхний токен под точкой; совместим с прежним выбором по клику. */
export function tokenAtPoint(
  scene: SceneRecord,
  point: ScenePoint,
): SceneToken | null {
  return tokensAtPoint(scene, point)[0] ?? null;
}

/** Переместить несколько фигур одним жестом: общий клэмп по их габаритам. */
export function movePrimitivesInGrid(
  scene: SceneRecord,
  ids: string[],
  dx: number,
  dy: number,
): SceneRecord {
  const selected = scene.primitives.filter((primitive) =>
    ids.includes(primitive.id),
  );
  if (selected.length === 0) return scene;
  const bounds = selected.map(primitiveMoveBounds);
  const left = Math.min(...bounds.map((item) => item.x));
  const top = Math.min(...bounds.map((item) => item.y));
  const right = Math.max(...bounds.map((item) => item.x + item.w));
  const bottom = Math.max(...bounds.map((item) => item.y + item.h));
  const limitedDx = snapShiftIntoRange(dx, -left, scene.grid.cols - right);
  const limitedDy = snapShiftIntoRange(dy, -top, scene.grid.rows - bottom);
  const idSet = new Set(ids);
  return {
    ...scene,
    primitives: scene.primitives.map((primitive) =>
      idSet.has(primitive.id)
        ? translatePrimitive(primitive, limitedDx, limitedDy)
        : primitive,
    ),
  };
}

export type ResizeCorner = 'nw' | 'ne' | 'se' | 'sw';

/**
 * Потянуть угол выбранной фигуры. Работает для прямоугольника и эллипса:
 * противоположный угол остаётся на месте, минимальный размер — полклетки,
 * результат не выходит за сетку. Полигоны тянутся вершинами (этап вершины).
 */
export function resizePrimitiveInGrid(
  scene: SceneRecord,
  id: string,
  corner: ResizeCorner,
  point: ScenePoint,
): SceneRecord {
  const primitive = scene.primitives.find((item) => item.id === id);
  // Группу масштабируют целиком (пока не реализовано), а кривая/дуга/полигон
  // тянутся вершинами; ручки масштаба есть только у одиночных rect/ellipse/label.
  if (!primitive || primitive.groupId !== undefined) return scene;
  // Ручки масштаба тянут локальную геометрию; для матрицы это этап 3
  // (`M' = M ∘ S_local`), поэтому сейчас трансформированная фигура не
  // меняется, как и прочие неподдерживаемые виды.
  if (activeSceneMatrix(primitive)) return scene;
  if (primitive.kind === 'label') {
    const bounds = labelLocalBounds(primitive);
    const startDistance = Math.hypot(bounds.w / 2, bounds.h / 2);
    const distance = Math.hypot(point.x - primitive.x, point.y - primitive.y);
    const nextSize = ((primitive.size ?? 1) * distance) / startDistance;
    return updateLabelSize(scene, id, nextSize);
  }
  if (['polyline', 'polygon', 'path', 'arc'].includes(primitive.kind)) {
    return scene;
  }
  const target = clampScenePoint(point, scene.grid);
  const bounds = primitiveBounds(primitive);
  const anchorX =
    corner === 'nw' || corner === 'sw' ? bounds.x + bounds.w : bounds.x;
  const anchorY =
    corner === 'nw' || corner === 'ne' ? bounds.y + bounds.h : bounds.y;
  const minX = Math.min(anchorX, target.x);
  const minY = Math.min(anchorY, target.y);
  const maxX = Math.max(anchorX, target.x);
  const maxY = Math.max(anchorY, target.y);
  const minExtent = primitive.kind === 'ellipse' ? 1 : SCENE_SNAP;
  const w = Math.max(minExtent, snapCell(maxX - minX));
  const h = Math.max(minExtent, snapCell(maxY - minY));
  const x = clamp(snapCell(minX), 0, scene.grid.cols - w);
  const y = clamp(snapCell(minY), 0, scene.grid.rows - h);

  if (primitive.kind === 'rect') {
    return updatePrimitiveById(scene, id, (item) =>
      item.kind === 'rect' ? { ...item, x, y, w, h } : item,
    );
  }
  return updatePrimitiveById(scene, id, (item) =>
    item.kind === 'ellipse'
      ? {
          ...item,
          cx: x + w / 2,
          cy: y + h / 2,
          rx: w / 2,
          ry: h / 2,
        }
      : item,
  );
}
