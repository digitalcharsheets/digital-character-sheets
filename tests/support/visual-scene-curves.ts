import type {
  SceneArcPrimitive,
  SceneGrid,
  ScenePatch,
  ScenePathContour,
  ScenePathPrimitive,
  ScenePathSegment,
  ScenePoint,
  ScenePrimitive,
} from '@/lib/scene';

/**
 * ─── LANDMARK: CURVES VISUAL FIXTURE ──────────────────────────────────────
 * Сцена «Curves showcase» (24×16) для визуальных эталонов D74a: показывает
 * результаты ножа и ядра L/A/C в одном кадре, без интерактивных шагов.
 *
 * Верхний ряд:
 * - Круг, разрезанный горизонталью: две замкнутые `arc`-половины (верх —
 *   вода, низ — опасность), хорда по `y = 4.2`.
 * - Круг, разрезанный диагональю 45°: две замкнутые `arc` с точными углами
 *   45°/225° (не 0/180), поэтому видно, что нож считает углы дуги.
 * - Эллипс, разрезанный горизонталью: две замкнутые `arc` (углы 0°/180° на
 *   том же эллипсе), без 32-угольника.
 * - Круглая стена с проёмом Window: открытая `arc` с разрывом справа
 *   (72° ≈ 2.5 клетки по окружности радиуса 2).
 *
 * Нижний ряд:
 * - Эллипс, разрезанный диагональю: две замкнутые `arc` по углам
 *   пересечения диагонали с эллипсом (`atan(rx/ry)`).
 * - Window по заливке: круг с прямоугольной щелью-дыркой (evenodd-контур
 *   `L` внутри дугового контура `A`), как после вычитания полосы.
 * - Кубическая заливка: замкнутый `C`-контур-«боб» и вторая кубическая
 *   форма, мигрированная из v6-`path` с якорями Catmull-Rom.
 * - Смешанный `path`: замкнутая капсула `L+A` (заливка) и открытая
 *   кубическая волна в одном примитиве.
 * - Прямоугольник-подложка, подписи и метка заголовка, чтобы кадр читался
 *   как сцена.
 *
 * Геометрия точная (off-grid), все концы и полные эллипсы `A` — в сетке;
 * `catmullClosedContour` повторяет формулу миграции v6→v7 (натяжение 1/6).
 */

export const CURVES_SCENE_NAME = 'Curves showcase';
export const CURVES_GRID: SceneGrid = {
  cols: 24,
  rows: 16,
  unit: 'ft',
  size: 5,
};

const ID = {
  floor: 'sp_CRV0000001',
  circleTop: 'sp_CRV0000002',
  circleBottom: 'sp_CRV0000003',
  circleDiagA: 'sp_CRV0000004',
  circleDiagB: 'sp_CRV0000005',
  ellipseFlatTop: 'sp_CRV0000006',
  ellipseFlatBottom: 'sp_CRV0000007',
  roundWall: 'sp_CRV0000008',
  ellipseDiagA: 'sp_CRV0000009',
  ellipseDiagB: 'sp_CRV000000A',
  windowSlot: 'sp_CRV000000B',
  cubicBlob: 'sp_CRV000000C',
  migratedCurve: 'sp_CRV000000D',
  capsuleWave: 'sp_CRV000000E',
  title: 'sp_CRV000000F',
  labelCircle: 'sp_CRV0000010',
  labelCircleDiag: 'sp_CRV0000011',
  labelFlat: 'sp_CRV0000012',
  labelWall: 'sp_CRV0000013',
  labelEllipseDiag: 'sp_CRV0000014',
  labelSlot: 'sp_CRV0000015',
  labelBlob: 'sp_CRV0000016',
  labelMigrated: 'sp_CRV0000017',
  labelCapsule: 'sp_CRV0000018',
} as const;

/** Кубика Catmull-Rom 1/6 для замкнутого контура (та же формула, что в миграции). */
function catmullClosedContour(
  anchors: readonly ScenePoint[],
): ScenePathContour {
  const count = anchors.length;
  const segments: ScenePathSegment[] = [];
  for (let index = 0; index < count; index += 1) {
    const p0 = anchors[(index - 1 + count) % count];
    const p1 = anchors[index];
    const p2 = anchors[(index + 1) % count];
    const p3 = anchors[(index + 2) % count];
    segments.push({
      type: 'C',
      c1x: p1.x + (p2.x - p0.x) / 6,
      c1y: p1.y + (p2.y - p0.y) / 6,
      c2x: p2.x - (p3.x - p1.x) / 6,
      c2y: p2.y - (p3.y - p1.y) / 6,
      x: p2.x,
      y: p2.y,
    });
  }
  return { closed: true, start: { ...anchors[0] }, segments };
}

/** Угол пересечения эллипса (rx, ry) с диагональю 45° через центр. */
function diagonalCutDeg(rx: number, ry: number): number {
  return (Math.atan2(rx, ry) * 180) / Math.PI;
}
const ELLIPSE_DIAG = {
  cx: 3,
  cy: 10.9,
  rx: 2.2,
  ry: 1.4,
};
const ELLIPSE_DIAG_ANGLE = diagonalCutDeg(ELLIPSE_DIAG.rx, ELLIPSE_DIAG.ry);

/** Замкнутый кубический контур-«боб»: асимметричные C, а не овал. */
const CUBIC_BLOB: ScenePathContour = {
  closed: true,
  start: { x: 12.2, y: 9.5 },
  segments: [
    {
      type: 'C',
      c1x: 13.5,
      c1y: 9.2,
      c2x: 14.5,
      c2y: 10.1,
      x: 14,
      y: 11,
    },
    {
      type: 'C',
      c1x: 13.6,
      c1y: 11.9,
      c2x: 12.9,
      c2y: 12.3,
      x: 12.1,
      y: 12,
    },
    {
      type: 'C',
      c1x: 11.4,
      c1y: 11.7,
      c2x: 10.3,
      c2y: 11.6,
      x: 10.2,
      y: 10.8,
    },
    {
      type: 'C',
      c1x: 10.1,
      c1y: 10,
      c2x: 11.2,
      c2y: 9.3,
      x: 12.2,
      y: 9.5,
    },
  ],
};

/** Капсула `L+A+L+A`: вертикальный стадион (концы — точные полуокружности). */
const CAPSULE: ScenePathContour = {
  closed: true,
  start: { x: 20.6, y: 9.6 },
  segments: [
    { type: 'L', x: 22, y: 9.6 },
    {
      type: 'A',
      rx: 1.2,
      ry: 1.2,
      rotation: 0,
      largeArc: false,
      sweep: true,
      x: 22,
      y: 12,
    },
    { type: 'L', x: 20.6, y: 12 },
    {
      type: 'A',
      rx: 1.2,
      ry: 1.2,
      rotation: 0,
      largeArc: false,
      sweep: true,
      x: 20.6,
      y: 9.6,
    },
  ],
};

/** Открытая кубическая волна в том же `path`, что и капсула. */
const CUBIC_WAVE: ScenePathContour = {
  closed: false,
  start: { x: 19.8, y: 13.8 },
  segments: [
    {
      type: 'C',
      c1x: 20.8,
      c1y: 13.3,
      c2x: 21.8,
      c2y: 14.3,
      x: 22.8,
      y: 13.8,
    },
  ],
};

/**
 * Круг с прямоугольной щелью-дыркой: дуговой контур `A` + контур `L`-дырки
 * (evenodd). Так выглядит заливка после Window-вычитания полосы 0.8 клетки;
 * полный эллипс дуг и все концы — в сетке.
 */
const WINDOW_SLOT_CONTOURS: ScenePathContour[] = [
  {
    closed: true,
    start: { x: 7.8, y: 8.9 },
    segments: [
      {
        type: 'A',
        rx: 2,
        ry: 2,
        rotation: 0,
        largeArc: false,
        sweep: true,
        x: 7.8,
        y: 12.9,
      },
      {
        type: 'A',
        rx: 2,
        ry: 2,
        rotation: 0,
        largeArc: false,
        sweep: true,
        x: 7.8,
        y: 8.9,
      },
    ],
  },
  {
    closed: true,
    start: { x: 6.3, y: 10.5 },
    segments: [
      { type: 'L', x: 9.3, y: 10.5 },
      { type: 'L', x: 9.3, y: 11.3 },
      { type: 'L', x: 6.3, y: 11.3 },
    ],
  },
];

function arc(
  id: string,
  geometry: Pick<
    SceneArcPrimitive,
    'cx' | 'cy' | 'rx' | 'ry' | 'start' | 'end' | 'closed' | 'width'
  >,
  style: Pick<SceneArcPrimitive, 'role' | 'opacity' | 'label'>,
): SceneArcPrimitive {
  return { id, kind: 'arc', ...geometry, ...style };
}

function path(
  id: string,
  contours: ScenePathContour[],
  style: Pick<ScenePathPrimitive, 'role' | 'opacity' | 'label' | 'width'>,
): ScenePathPrimitive {
  return { id, kind: 'path', fillRule: 'evenodd', contours, ...style };
}

function label(id: string, x: number, y: number, text: string, size = 1) {
  return { id, kind: 'label' as const, x, y, text, opacity: 0.9, size };
}

export const CURVES_IDS = {
  /** Восемь замкнутых дуг: круг/эллипс, разрезанные на две половины. */
  closedArcs: [
    ID.circleTop,
    ID.circleBottom,
    ID.circleDiagA,
    ID.circleDiagB,
    ID.ellipseFlatTop,
    ID.ellipseFlatBottom,
    ID.ellipseDiagA,
    ID.ellipseDiagB,
  ],
  /** Открытая круглая стена с проёмом Window. */
  openArcs: [ID.roundWall],
  /** Четыре `path`: Window-щель, кубический «боб», миграция и капсула+волна. */
  paths: [ID.windowSlot, ID.cubicBlob, ID.migratedCurve, ID.capsuleWave],
  title: ID.title,
} as const;

export const CURVES_PRIMITIVES: ScenePrimitive[] = [
  {
    id: ID.floor,
    kind: 'rect',
    x: 0,
    y: 0,
    w: 24,
    h: 16,
    role: 'floor',
    opacity: 0.5,
  },
  // Круг Split по горизонтали: верхняя (180→360) и нижняя (0→180) половины.
  arc(
    ID.circleTop,
    {
      cx: 3.3,
      cy: 4.2,
      rx: 2.1,
      ry: 2.1,
      start: 180,
      end: 360,
      closed: true,
    },
    { role: 'water', opacity: 1 },
  ),
  arc(
    ID.circleBottom,
    { cx: 3.3, cy: 4.2, rx: 2.1, ry: 2.1, start: 0, end: 180, closed: true },
    { role: 'hazard', opacity: 0.9 },
  ),
  // Круг Split по диагонали 45°: две половины, углы 45°/225° на той же дуге.
  arc(
    ID.circleDiagA,
    { cx: 8.7, cy: 4.2, rx: 2.1, ry: 2.1, start: 45, end: 225, closed: true },
    { role: 'water', opacity: 1 },
  ),
  arc(
    ID.circleDiagB,
    {
      cx: 8.7,
      cy: 4.2,
      rx: 2.1,
      ry: 2.1,
      start: 225,
      end: 405,
      closed: true,
    },
    { role: 'floor', opacity: 1 },
  ),
  // Эллипс Split по горизонтали: нижняя (0→180) и верхняя (180→360) дуги.
  arc(
    ID.ellipseFlatTop,
    {
      cx: 14.3,
      cy: 4.2,
      rx: 2.5,
      ry: 1.5,
      start: 180,
      end: 360,
      closed: true,
    },
    { role: 'hazard', opacity: 0.9 },
  ),
  arc(
    ID.ellipseFlatBottom,
    {
      cx: 14.3,
      cy: 4.2,
      rx: 2.5,
      ry: 1.5,
      start: 0,
      end: 180,
      closed: true,
    },
    { role: 'water', opacity: 1 },
  ),
  // Круглая стена с проёмом Window 3 клетки (разрыв 72° справа).
  arc(
    ID.roundWall,
    {
      cx: 20.4,
      cy: 4.2,
      rx: 2,
      ry: 2,
      start: 36,
      end: 324,
      closed: false,
      width: 0.24,
    },
    { role: 'wall', opacity: 1 },
  ),
  // Эллипс Split по диагонали: углы пересечения с диагональю, не 0/180.
  arc(
    ID.ellipseDiagA,
    {
      cx: ELLIPSE_DIAG.cx,
      cy: ELLIPSE_DIAG.cy,
      rx: ELLIPSE_DIAG.rx,
      ry: ELLIPSE_DIAG.ry,
      start: ELLIPSE_DIAG_ANGLE,
      end: ELLIPSE_DIAG_ANGLE + 180,
      closed: true,
    },
    { role: 'water', opacity: 1 },
  ),
  arc(
    ID.ellipseDiagB,
    {
      cx: ELLIPSE_DIAG.cx,
      cy: ELLIPSE_DIAG.cy,
      rx: ELLIPSE_DIAG.rx,
      ry: ELLIPSE_DIAG.ry,
      start: ELLIPSE_DIAG_ANGLE + 180,
      end: ELLIPSE_DIAG_ANGLE + 360,
      closed: true,
    },
    { role: 'hazard', opacity: 0.9 },
  ),
  // Window по заливке: круг с прямоугольной щелью-дыркой (evenodd).
  path(ID.windowSlot, WINDOW_SLOT_CONTOURS, {
    role: 'water',
    opacity: 1,
  }),
  // Кубические формы: боб (C) и миграция v6-кривой (Catmull-Rom → C).
  path(ID.cubicBlob, [CUBIC_BLOB], {
    role: 'hazard',
    opacity: 0.85,
  }),
  path(
    ID.migratedCurve,
    [
      catmullClosedContour([
        { x: 15.4, y: 9.6 },
        { x: 18.4, y: 9.6 },
        { x: 18, y: 12.2 },
        { x: 15.2, y: 12 },
      ]),
    ],
    { role: 'water', opacity: 0.95 },
  ),
  // Смешанный path: замкнутая капсула `L+A` (заливка) и открытая
  // кубическая волна (обводка) в одном примитиве.
  path(ID.capsuleWave, [CAPSULE, CUBIC_WAVE], {
    role: 'water',
    opacity: 1,
    width: 0.24,
  }),
  label(ID.title, 12, 1, 'ARCS · WINDOWS · CUBICS', 1.2),
  label(ID.labelCircle, 3.5, 3.5, 'Split circle'),
  label(ID.labelCircleDiag, 8, 3.5, 'Diagonal split'),
  label(ID.labelFlat, 14.5, 3.5, 'Flat cut'),
  label(ID.labelWall, 20.5, 4, 'Window wall'),
  label(ID.labelEllipseDiag, 3, 10.5, 'Diagonal ellipse'),
  label(ID.labelSlot, 8, 11, 'Window slot'),
  label(ID.labelBlob, 12, 11, 'Cubic floor'),
  label(ID.labelMigrated, 16.5, 11, 'Migrated curve'),
  label(ID.labelCapsule, 21.5, 13, 'Capsule + wave'),
];

export const CURVES_PATCH: ScenePatch = {
  name: CURVES_SCENE_NAME,
  grid: CURVES_GRID,
  background: 'stone-dark',
  primitives: CURVES_PRIMITIVES,
  visibleToPlayers: true,
};
