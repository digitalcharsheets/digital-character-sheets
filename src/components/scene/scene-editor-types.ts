/** Состояние редактора сцены, общее для панелей и канваса. */

import type {
  OcclusionMode,
  ResizeCorner,
  SceneFitMode,
  ScenePoint,
  ScenePortal,
  ScenePrimitiveRole,
  SceneRecord,
  SceneRenderModel,
  SceneSelection,
  TransformFrame,
  TransformTarget,
} from '@/lib/scene';

/** Геометрические инструменты: роль поверхности выбирается отдельно. */
export type SceneTool =
  | 'select'
  | 'hand'
  | 'marquee'
  | 'rect'
  | 'ellipse'
  | 'polygon'
  | 'line'
  | 'curve'
  | 'knife'
  | 'label'
  | 'token';

export const SCENE_ROLES: ScenePrimitiveRole[] = [
  'floor',
  'wall',
  'door',
  'water',
  'hazard',
  'decor',
];

export type { SceneSelection } from '@/lib/scene';

/** Вкладки правой панели редактора: свойства, слои, сцена, ходы. */
export type ScenePanelTab = 'properties' | 'layers' | 'scene' | 'initiative';

/**
 * Масштаб и панорама канваса редактора; запоминаются на сцену в сессии и
 * localStorage.
 */
export interface SceneView {
  zoom: number;
  panX: number;
  panY: number;
}

export const SCENE_VIEW_DEFAULT: SceneView = { zoom: 1, panX: 0, panY: 0 };
/** Нижняя граница — 25%: пресет «Руки» 25% должен реально уменьшать карту. */
export const SCENE_ZOOM_MIN = 0.25;
export const SCENE_ZOOM_MAX = 4;

/** Ширина проёма ножа в режиме «Окно», в клетках. */
export type KnifeWindowSize = 1 | 2 | 3;

/**
 * Ручка трансформации под указателем: ручка поворота или угол масштаба.
 * `rotate` проверяется первой, чтобы не перекрываться углом рамки.
 */
export type TransformHandle = 'rotate' | ResizeCorner;

/**
 * Жест трансформации (поворот или масштаб). `preview` — сцена на начало
 * жеста: кандидат всегда считается от оригинала, а `current` хранит
 * последний принятый результат, чтобы невалидный ход за границей холста
 * останавливал жест, а не откатывал фигуру к старту. `target`/`frame` тоже
 * сняты на старте: pivot и локальные оси не должны «плыть» во время жеста.
 */
interface TransformDragBase {
  preview: SceneRecord;
  target: TransformTarget;
  frame: TransformFrame;
  start: ScenePoint;
  current: SceneRecord | null;
  /** Дельта угла для индикатора (только у поворота). */
  angle?: number;
}

export type TransformDrag =
  | (TransformDragBase & { kind: 'rotate' })
  | (TransformDragBase & { kind: 'resize'; corner: ResizeCorner });

/**
 * Жест указателя в редакторе: `preview` — локальная копия сцены на время
 * жеста, `onChange` вызывается один раз по завершении. Run-режим живёт в
 * отдельном канвасе и этот тип не использует.
 */
export type SceneDragState =
  | {
      kind: 'token';
      preview: SceneRecord;
      tokenId: string;
      start: ScenePoint;
      tokenX: number;
      tokenY: number;
    }
  | {
      kind: 'move';
      preview: SceneRecord;
      selection: SceneSelection;
      start: ScenePoint;
    }
  | {
      kind: 'marquee';
      start: ScenePoint;
      current: ScenePoint;
    }
  | { kind: 'draw'; preview: SceneRecord; start: ScenePoint }
  | {
      kind: 'knife';
      /** Сырые мировые координаты начала и конца разреза (без снапа). */
      start: ScenePoint;
      current: ScenePoint;
    }
  | TransformDrag
  | {
      kind: 'pan';
      startClientX: number;
      startClientY: number;
      panX: number;
      panY: number;
    };

/** Пропсы канваса сцены: редактор, просмотрщик и run-режим. */
export interface SceneCanvasProps {
  scene: SceneRecord;
  /** Инструмент редактора; в run-режиме не используется. */
  tool?: SceneTool;
  /** Роль поверхности для рисования; в run-режиме не используется. */
  role?: ScenePrimitiveRole;
  selection: SceneSelection;
  view: SceneView;
  readOnly?: boolean;
  /**
   * Режим ведения: геометрия и примитивы заблокированы, интерактивны только
   * токены и переходы. Не путать с `readOnly` — тот выключает всё.
   */
  runMode?: boolean;
  /** run-режим: id сцены → название для подписей переходов. */
  portalTargetNames?: Record<string, string>;
  /** run-режим: клик по маркеру перехода. */
  onPortalActivate?: (portal: ScenePortal) => void;
  /**
   * Разрешить зум колесом в read-only просмотре. Превью в карточке и макет
   * экрана колесо не перехватывают, а полноэкранный просмотрщик — да: там
   * это единственный способ приблизить карту без кнопок.
   */
  wheelZoom?: boolean;
  /** Read-only просмотр: панорама левой кнопкой или пальцем с любой точки. */
  panOnDrag?: boolean;
  /**
   * Режим кадра карты: `grid` (дефолт) — полная сетка редактора; `content` —
   * авто-кадр по занятому месту (передаёт только read-only просмотрщик).
   * В run-режиме игнорируется: GM-RUN остаётся на полной сетке.
   */
  fit?: SceneFitMode;
  onChange: (scene: SceneRecord) => void;
  onSelect: (selection: SceneSelection) => void;
  onViewChange: (view: SceneView) => void;
  /** memberId → цвет профиля (PC-токены в редакторе). */
  memberColors?: Record<string, string>;
  /** Режим перекрытий устройства; без пропа читается общий localStorage. */
  occlusionMode?: OcclusionMode;
  /**
   * Готовая render-модель для read-only просмотра (allowlist-вид с цветом PC
   * и HP-кольцами). В редакторе игнорируется: там карта строится из записи и
   * локального превью жеста.
   */
  renderModel?: SceneRenderModel;
  /** Действия выделения из контроллера редактора (для контекстного меню). */
  onDuplicateSelection?: () => void;
  onDeleteSelection?: () => void;
  onGroupSelection?: () => void;
  onUngroupSelection?: () => void;
  onMoveSelectionLayer?: (direction: 'forward' | 'backward') => void;
  onApplySelectionRole?: (role: ScenePrimitiveRole) => void;
  onOpenPanel?: (tab: ScenePanelTab, focusSelector?: string) => void;
  onClearSelection?: () => void;
  onFitView?: () => void;
  /** Новые метки: размер текста и прозрачность из второй строки тулбара. */
  labelSize?: number;
  labelOpacity?: number;
  /** Новые токены: вид и размер из второй строки тулбара. */
  tokenKind?: 'pc' | 'npc' | 'enemy';
  tokenSize?: 1 | 2 | 3;
  /** Новые кривые: замкнут ли контур (вторая строка тулбара). */
  curveClosed?: boolean;
  /** Нож: разрез по отрезку в сырых мировых координатах. */
  onKnife?: (a: ScenePoint, b: ScenePoint) => void;
}
