import type {
  SceneTool,
  SceneView,
} from '@/components/scene/scene-editor-types';
import { sameSceneContent } from '@/components/scene/scene-token-drag';
import type { TranslationKey, TranslationVars } from '@/lib/i18n';
import {
  addVertexAt,
  deleteVertexHandle,
  describeVertexHandles,
  hitTestVertexHandle,
  moveVertexHandle,
  nudgeVertexHandle,
  primitiveIdsOf,
  SCENE_CELL_PX,
  setPathArcFlags,
  tokenIdsOf,
  VERTEX_HANDLE_RADIUS_PX,
  vertexPrimitiveMatrix,
  vertexWorldToLocal,
  type SceneMatrix,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
  type SceneSelection,
  type VertexHandle,
  type VertexHandleHit,
  type VertexHandleSet,
  type VertexPathArcFlags,
  type VertexPathArcInfo,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE VERTEX EDIT ──────────────────────────────────────────
 * Чистая логика UI правки вершин (без React/DOM): какие ручки показывать,
 * выбор ручки под указателем, drag-превью от сцены на старт жеста и гейты
 * контекстного меню. Математика правки живёт в `ops/vertex-edit.ts`; здесь
 * только политика редактора и перевод мировых/экранных величин.
 *
 * Ручки показываются у одиночного выделенного `polygon`/`polyline`/`path`/
 * `arc` (в т.ч. одиночного участника группы через Ctrl/Cmd) и заменяют
 * resize/rotate-ручки v8: у этих видов только вершины, у rect/ellipse/label —
 * прежние resize-ручки, у полной группы и множественного выделения — рамка
 * трансформации. Числовой поворот/масштаб/наклон остаётся в инспекторе.
 *
 * Drag всегда считается от записи на pointerdown: `moveVertexHandle` —
 * абсолютная цель, поэтому инкрементальный сдвиг копил бы округление дуг и
 * углов. На pointerup коммитится последний кадр, `onChange` вызывается один
 * раз (один шаг undo); Esc/pointercancel просто выбрасывают превью. Если ops
 * вернул тот же `scene` (===), шаг undo не создаётся.
 */

/** Минимальный шаг стрелок по локальной сетке (как у переноса выделения). */
export const VERTEX_NUDGE_STEP = 0.5;
/** Шаг стрелок с Shift — крупнее, как у переноса выделения (2.5 клетки). */
export const VERTEX_NUDGE_COARSE_STEP = 2.5;

/** Допуск двойного клика по ребру/сегменту в экранных px. */
export const VERTEX_ADD_TOLERANCE_PX = { desktop: 16, touch: 28 } as const;

const ANCHOR_EPSILON = 1e-6;

type Translate = (key: TranslationKey, vars?: TranslationVars) => string;

/** Ручки выделенного одиночного vertex-примитива либо `null`. */
export function vertexOverlayFor(
  scene: SceneRecord,
  selection: SceneSelection,
  options: { tool: SceneTool; readOnly?: boolean },
): VertexHandleSet | null {
  if (options.readOnly || options.tool !== 'select') return null;
  const primitiveIds = primitiveIdsOf(selection);
  if (primitiveIds.length !== 1 || tokenIdsOf(selection).length > 0) {
    return null;
  }
  const primitive = scene.primitives.find(
    (item) => item.id === primitiveIds[0],
  );
  if (!primitive) return null;
  const descriptor = describeVertexHandles(primitive);
  return descriptor.editable && descriptor.handles.length > 0
    ? descriptor
    : null;
}

/** Экранных px в одной мировой клетке при текущем кадре канваса. */
export function vertexPxPerCell(
  metrics: { fit: number },
  view: Pick<SceneView, 'zoom'>,
): number {
  return metrics.fit * SCENE_CELL_PX * view.zoom;
}

/** Радиус захвата ручки: палец/перо получают увеличенную тач-зону. */
export function vertexRadiusPx(pointerType?: string): number {
  return pointerType === 'touch' || pointerType === 'pen'
    ? VERTEX_HANDLE_RADIUS_PX.touch
    : VERTEX_HANDLE_RADIUS_PX.desktop;
}

/** Ближайшая ручка в пределах экранного радиуса (приоритеты — в ops). */
export function hitVertexHandle(
  descriptor: VertexHandleSet,
  worldPoint: ScenePoint,
  options: { pxPerCell: number; pointerType?: string },
): VertexHandleHit | null {
  return hitTestVertexHandle(descriptor.handles, worldPoint, {
    radiusPx: vertexRadiusPx(options.pointerType),
    pxPerCell: options.pxPerCell,
  });
}

/** Шаг стрелок: 0.5 клетки, с Shift — 2.5 (как перенос выделения). */
export function vertexNudgeStep(shift: boolean): number {
  return shift ? VERTEX_NUDGE_COARSE_STEP : VERTEX_NUDGE_STEP;
}

/**
 * Приближённый линейный масштаб матрицы (максимум длин столбцов): нужен,
 * чтобы перевести экранный допуск добавления в локальные клетки примитива
 * под `matrix` v8. Для identity = 1.
 */
function matrixScale(matrix: SceneMatrix): number {
  const [a, b, c, d] = matrix;
  const scale = Math.max(Math.hypot(a, b), Math.hypot(c, d));
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/**
 * Добавление вершины по мировой точке двойного клика с гейтом `maxDistance`:
 * указатель должен попасть в ребро/сегмент ближе экранного допуска, иначе
 * `addVertexAt` вернёт исходную сцену и вершина не появится.
 */
export function addVertexAtPoint(
  scene: SceneRecord,
  primitiveId: string,
  worldPoint: ScenePoint,
  options: { pxPerCell: number; pointerType?: string },
): SceneRecord {
  if (!Number.isFinite(options.pxPerCell) || options.pxPerCell <= 0) {
    return scene;
  }
  const primitive = scene.primitives.find((item) => item.id === primitiveId);
  if (!primitive) return scene;
  const tolerancePx =
    options.pointerType === 'touch' || options.pointerType === 'pen'
      ? VERTEX_ADD_TOLERANCE_PX.touch
      : VERTEX_ADD_TOLERANCE_PX.desktop;
  const maxDistance =
    tolerancePx /
    (options.pxPerCell * matrixScale(vertexPrimitiveMatrix(primitive)));
  return addVertexAt(scene, primitiveId, worldPoint, { maxDistance });
}

/**
 * Подпись ручки для `aria-label`/`title`: вид, номер вершины/якоря/сегмента
 * и ось радиуса. Нумерация в UI — с единицы, как у вершин в подсказках.
 */
export function vertexHandleLabel(handle: VertexHandle, t: Translate): string {
  switch (handle.kind) {
    case 'vertex':
      return handle.ring
        ? t('scenes.vertexHandleHoleVertex', {
            hole: handle.ring,
            index: handle.index + 1,
          })
        : t('scenes.vertexHandleVertex', { index: handle.index + 1 });
    case 'anchor':
      return t('scenes.vertexHandleAnchor', { index: handle.index + 1 });
    case 'control':
      return t('scenes.vertexHandleControl', {
        control: handle.control === 'c2' ? 2 : 1,
        segment: (handle.segment ?? handle.index) + 1,
      });
    case 'arc-center':
      return t('scenes.vertexHandleArcCenter');
    case 'arc-radius':
      return t('scenes.vertexHandleArcRadius', { axis: handle.axis ?? 'rx' });
    case 'arc-start':
      return t('scenes.vertexHandleArcStart');
    case 'arc-end':
      return t('scenes.vertexHandleArcEnd');
  }
}

/**
 * Жест перетаскивания ручки. `base` — сцена на pointerdown: каждый кадр
 * считается от неё, `current` — последний принятый кандидат (чтобы отказ
 * ops у границы холста останавливал ручку на последнем допустимом месте, а
 * не откатывал к старту).
 */
export interface VertexDrag {
  kind: 'vertex';
  primitiveId: string;
  handleId: string;
  base: SceneRecord;
  start: ScenePoint;
  handleWorld: ScenePoint;
  startLocal: ScenePoint;
  current: SceneRecord | null;
}

export interface VertexPreviewResult {
  preview: SceneRecord;
  accepted: boolean;
  /** Указатель вернулся к исходной позиции ручки — превью сброшено. */
  reset: boolean;
}

/** Начать drag ручки: сцена, мировое положение ручки и локальная точка. */
export function beginVertexDrag(
  scene: SceneRecord,
  primitiveId: string,
  handle: VertexHandle,
  point: ScenePoint,
): VertexDrag {
  return {
    kind: 'vertex',
    primitiveId,
    handleId: handle.id,
    base: scene,
    start: point,
    handleWorld: handle.world,
    startLocal: handle.local,
    current: null,
  };
}

function basePrimitiveOf(drag: VertexDrag): ScenePrimitive | null {
  return (
    drag.base.primitives.find((item) => item.id === drag.primitiveId) ?? null
  );
}

/**
 * Кадр drag-а: ручка ведётся дельтой указателя от точки нажатия (нажатие
 * рядом с ручкой не даёт прыжка), кандидат считается от `base`. Если ops
 * вернул исходную сцену: возврат к стартовой точке — сброс превью, иначе
 * остаёмся на последнем допустимом кадре (`current`) либо на `base`.
 */
export function nextVertexPreview(
  drag: VertexDrag,
  point: ScenePoint,
): VertexPreviewResult {
  const target: ScenePoint = {
    x: drag.handleWorld.x + (point.x - drag.start.x),
    y: drag.handleWorld.y + (point.y - drag.start.y),
  };
  const candidate = moveVertexHandle(
    drag.base,
    drag.primitiveId,
    drag.handleId,
    target,
  );
  if (candidate !== drag.base) {
    return { preview: candidate, accepted: true, reset: false };
  }
  const primitive = basePrimitiveOf(drag);
  const local = primitive ? vertexWorldToLocal(primitive, target) : null;
  // У точечных фигур вершина снапится к 0.5, поэтому «та же точка» — это
  // половина шага вокруг стартовой локальной позиции; у path/arc округление
  // до 1e-6, и совпадение означает буквально ту же локальную точку.
  const snapEpsilon =
    primitive && (primitive.kind === 'polygon' || primitive.kind === 'polyline')
      ? VERTEX_NUDGE_STEP / 2
      : ANCHOR_EPSILON;
  const atOrigin =
    local !== null &&
    Math.hypot(local.x - drag.startLocal.x, local.y - drag.startLocal.y) <=
      snapEpsilon + 1e-9;
  if (atOrigin) {
    return { preview: drag.base, accepted: false, reset: true };
  }
  return {
    preview: drag.current ?? drag.base,
    accepted: false,
    reset: false,
  };
}

/** Состояние drag-а после кадра: `current` — последний принятый кандидат. */
export function advanceVertexDrag(
  drag: VertexDrag,
  result: VertexPreviewResult,
): VertexDrag {
  return {
    ...drag,
    current: result.accepted
      ? result.preview
      : result.reset
        ? null
        : drag.current,
  };
}

/**
 * Итог жеста для `onChange`: последний кадр, если сцена реально изменилась,
 * иначе `null` (клик по ручке без сдвига не добавляет шаг undo).
 */
export function finishVertexDrag(
  drag: VertexDrag,
  preview: SceneRecord | null,
): SceneRecord | null {
  return preview !== null && !sameSceneContent(drag.base, preview)
    ? preview
    : null;
}

/** Контекст, из которого меню понимает, какие vertex-действия доступны. */
export interface VertexMenuContext {
  tool: SceneTool;
  selectedHandleId: string | null;
  worldPoint: ScenePoint | null;
}

/** `A`-сегмент `path` плюс доступность переключателей флагов. */
export interface VertexArcMenuInfo extends VertexPathArcInfo {
  canToggleLargeArc: boolean;
  canToggleSweep: boolean;
}

/** Флаги vertex-действий для контекстного меню (вычисляются из ops). */
export interface VertexMenuState {
  primitiveId: string;
  /** Точка, по которой «Добавить вершину» спроецирует новую вершину. */
  addPoint: ScenePoint | null;
  canAdd: boolean;
  deleteHandleId: string | null;
  canDelete: boolean;
  pathArcs: VertexArcMenuInfo[];
}

/**
 * Состав vertex-действий контекстного меню. Доступность («disabled по
 * контекст-флагам») проверяется теми же ops, что и выполнение: добавление —
 * `addVertexAt`, удаление — `deleteVertexHandle`, переключатель `A` —
 * `setPathArcFlags`; поэтому пункт гаснет ровно там, где операция была бы
 * no-op (лимит точек, минимум вершин, невалидная дуга, не-«Выбор»).
 *
 * Для `arc` и rect/ellipse/label меню возвращает `null`: у дуги нет
 * добавления/удаления (только ручки центра/радиусов/углов), у остальных —
 * resize/inline. Без точки клика (кнопка `⋯`, Shift+F10) добавление идёт по
 * центру габаритов: `addVertexAt` сам проецирует его на ближайшее ребро.
 */
export function vertexMenuState(
  scene: SceneRecord,
  selection: SceneSelection,
  context: VertexMenuContext,
): VertexMenuState | null {
  const descriptor = vertexOverlayFor(scene, selection, {
    tool: context.tool,
  });
  if (!descriptor || descriptor.kind === 'arc') return null;
  const selected = context.selectedHandleId
    ? (descriptor.handles.find(
        (handle) => handle.id === context.selectedHandleId,
      ) ?? null)
    : null;
  const addPoint: ScenePoint = context.worldPoint ?? {
    x: descriptor.bounds.x + descriptor.bounds.w / 2,
    y: descriptor.bounds.y + descriptor.bounds.h / 2,
  };
  const primitiveId = descriptor.primitiveId;
  const deleteHandleId = selected ? selected.id : null;
  return {
    primitiveId,
    addPoint,
    canAdd: addVertexAt(scene, primitiveId, addPoint) !== scene,
    deleteHandleId,
    canDelete:
      deleteHandleId !== null &&
      deleteVertexHandle(scene, primitiveId, deleteHandleId) !== scene,
    pathArcs: descriptor.pathArcs.map((arc) => ({
      ...arc,
      canToggleLargeArc:
        setPathArcFlags(scene, primitiveId, arc.contour, arc.segment, {
          largeArc: !arc.largeArc,
        }) !== scene,
      canToggleSweep:
        setPathArcFlags(scene, primitiveId, arc.contour, arc.segment, {
          sweep: !arc.sweep,
        }) !== scene,
    })),
  };
}

/** Удаление выбранной ручки: `null`, если ops не изменил сцену (no-op). */
export function deleteVertexByHandle(
  scene: SceneRecord,
  primitiveId: string,
  handleId: string,
): SceneRecord | null {
  const next = deleteVertexHandle(scene, primitiveId, handleId);
  return next === scene ? null : next;
}

/** Сдвиг ручки клавиатурой на шаг стрелок (локальные клетки). */
export function nudgeVertexByHandle(
  scene: SceneRecord,
  primitiveId: string,
  handleId: string,
  dx: number,
  dy: number,
  shift: boolean,
): SceneRecord | null {
  const step = vertexNudgeStep(shift);
  const next = nudgeVertexHandle(
    scene,
    primitiveId,
    handleId,
    dx * step,
    dy * step,
  );
  return next === scene ? null : next;
}

/** Переключатель флага `A`-сегмента: `null`, если ops не изменил сцену. */
export function setVertexArcFlags(
  scene: SceneRecord,
  primitiveId: string,
  contour: number,
  segment: number,
  flags: VertexPathArcFlags,
): SceneRecord | null {
  const next = setPathArcFlags(scene, primitiveId, contour, segment, flags);
  return next === scene ? null : next;
}
