import { ref } from './helpers';

/**
 * ─── LANDMARK: OPENAPI SCENE CURVES ────────────────────────────────────────
 * Схемы кривых сцены v7–v8: параметрическая дуга `arc` и `path` из контуров с
 * сегментами L/C/A (в v8 обе несут опциональную `matrix`, в v11 — `width`
 * у любой дуги). Вынесены из `scene.ts`, чтобы документ оставался в бюджете
 * 800 строк: `scene.ts` ссылается на `SceneArc`/`ScenePath` в
 * `ScenePrimitive.oneOf`, а общие `ScenePoint`/`SceneGroupId`/
 * `ScenePrimitiveRole`/`SceneMatrix` подключаются по `$ref` (сборка — в
 * `openapi/index.ts`).
 *
 * Геометрия v7 точная (off-grid): конечные точки сегментов и `start` лежат в
 * сетке, но не обязаны попадать на шаг 0.5; контрольные точки `C` могут
 * немного выходить за сетку; полный эллипс каждого `A`-сегмента и дуги `arc`
 * обязан помещаться в сетку. Это проверяет серверная валидация сцены; схема
 * фиксирует форму и диапазоны, которые от сетки не зависят.
 */

const PRIMITIVE_ID = {
  type: 'string',
  pattern: '^sp_[0-9A-HJKMNP-TV-Z]{10}$',
};

const OPACITY = { type: 'number', minimum: 0.05, maximum: 1 };

const DASH = {
  type: 'boolean',
  description: 'Dashed contour (any shape, not only polylines).',
};

const DASH_SPACING = {
  type: 'number',
  minimum: 1,
  maximum: 10,
  description: 'Dash gap in line widths; default 2.',
};

const LABEL = { type: 'string', maxLength: 80 };

export const WALL_MODE = {
  type: 'string',
  enum: ['line', 'area'],
  description:
    'Scene v12 closed wall mode: `line` contour or `area` filled footprint. Only a closed `role: "wall"` may carry it.',
};

const WIDTH = {
  type: 'number',
  minimum: 0.1,
  maximum: 2,
  description: 'Stroke width in cells; default 0.24.',
};

export const sceneCurveSchemas = {
  ScenePathLineSegment: {
    type: 'object',
    required: ['type', 'x', 'y'],
    description:
      'Straight segment `L` of a v7 path: from the previous point (contour `start` or the previous segment endpoint) to `(x, y)`. A zero-length `L` is rejected by validation.',
    properties: {
      type: { type: 'string', enum: ['L'] },
      x: { type: 'number', minimum: 0 },
      y: { type: 'number', minimum: 0 },
    },
    additionalProperties: false,
  },
  ScenePathCubicSegment: {
    type: 'object',
    required: ['type', 'c1x', 'c1y', 'c2x', 'c2y', 'x', 'y'],
    description:
      'Cubic Bézier segment `C` of a v7 path: two control points and the endpoint. The endpoint stays inside the grid; control points may overhang the grid slightly (Catmull-Rom on the border).',
    properties: {
      type: { type: 'string', enum: ['C'] },
      c1x: { type: 'number' },
      c1y: { type: 'number' },
      c2x: { type: 'number' },
      c2y: { type: 'number' },
      x: { type: 'number', minimum: 0 },
      y: { type: 'number', minimum: 0 },
    },
    additionalProperties: false,
  },
  ScenePathArcSegment: {
    type: 'object',
    required: ['type', 'rx', 'ry', 'rotation', 'largeArc', 'sweep', 'x', 'y'],
    description:
      'Elliptical arc segment `A` of a v7 path, SVG-like: `rx`/`ry` > 0, `rotation` is the ellipse axis angle in degrees (not a primitive rotation), `largeArc`/`sweep` are SVG flags, `(x, y)` is the endpoint. The full ellipse of the segment must fit the scene grid.',
    properties: {
      type: { type: 'string', enum: ['A'] },
      rx: { type: 'number', exclusiveMinimum: 0 },
      ry: { type: 'number', exclusiveMinimum: 0 },
      rotation: {
        type: 'number',
        description: 'Ellipse axis rotation in degrees.',
      },
      largeArc: { type: 'boolean' },
      sweep: { type: 'boolean' },
      x: { type: 'number', minimum: 0 },
      y: { type: 'number', minimum: 0 },
    },
    additionalProperties: false,
  },
  ScenePathSegment: {
    oneOf: [
      ref('ScenePathLineSegment'),
      ref('ScenePathCubicSegment'),
      ref('ScenePathArcSegment'),
    ],
    discriminator: { propertyName: 'type' },
    description:
      'One segment of a v7 path contour: `L` (line), `C` (cubic Bézier) or `A` (elliptical arc). Strict paths keep the segment type: `A`/`C` are never silently flattened to `L` in the stored scene.',
  },
  ScenePathContour: {
    type: 'object',
    required: ['closed', 'start', 'segments'],
    description:
      'Contour of a v7 path: `start` point and a non-empty chain of L/C/A segments. A closed contour gets an implicit straight closing line unless the last segment returns to `start`; open contours are stroked. A closed contour needs at least 2 segments, an open one at least 1.',
    properties: {
      closed: { type: 'boolean' },
      start: ref('ScenePoint'),
      segments: {
        type: 'array',
        minItems: 1,
        maxItems: 256,
        items: ref('ScenePathSegment'),
      },
    },
    additionalProperties: false,
  },
  SceneArc: {
    type: 'object',
    required: [
      'id',
      'kind',
      'role',
      'opacity',
      'cx',
      'cy',
      'rx',
      'ry',
      'start',
      'end',
      'closed',
    ],
    description:
      'Parametric elliptical arc (scene v7). Angles are degrees: 0° = +X, positive direction is clockwise in screen coordinates (y down); `0 <= start < 360` and `start < end < start + 360` (a full 360° turn is an `ellipse`, never an arc). Geometry is exact (off-grid); the full ellipse `cx ± rx`, `cy ± ry` must fit the scene grid. `closed: false` is an open arc/wall; `closed: true` is the area "arc + straight chord". Scene v12 allows `width` (0.1–2, default 0.24) on both: it strokes walls/doors and dashed contours, while a closed fill without a stroke stores it without a visible effect. `role`, `opacity`, `dash`, `dashSpacing`, `label`, an optional `groupId` and the scene-v8 affine `matrix` work as on other shapes; `points`/`holes` are not accepted.',
    properties: {
      id: PRIMITIVE_ID,
      kind: { type: 'string', enum: ['arc'] },
      role: ref('ScenePrimitiveRole'),
      opacity: OPACITY,
      cx: { type: 'number', minimum: 0 },
      cy: { type: 'number', minimum: 0 },
      rx: { type: 'number', exclusiveMinimum: 0 },
      ry: { type: 'number', exclusiveMinimum: 0 },
      start: {
        type: 'number',
        minimum: 0,
        exclusiveMaximum: 360,
        description: 'Start angle in degrees; 0° = +X, clockwise.',
      },
      end: {
        type: 'number',
        exclusiveMinimum: 0,
        description:
          'End angle in degrees; `start < end < start + 360` (a full turn is an ellipse).',
      },
      closed: {
        type: 'boolean',
        description:
          'false — open arc/wall; true — filled area bounded by the arc and its chord.',
      },
      width: {
        ...WIDTH,
        description:
          'Stroke width in cells (0.1–2); default 0.24. Allowed on any arc since scene v11: an open arc/wall uses it as stroke width, a closed arc as wall/door or dashed-contour width (a plain fill has no stroke, so width is not visible).',
      },
      wallMode: WALL_MODE,
      label: LABEL,
      dash: DASH,
      dashSpacing: DASH_SPACING,
      groupId: ref('SceneGroupId'),
      matrix: ref('SceneMatrix'),
    },
    additionalProperties: false,
  },
  ScenePath: {
    type: 'object',
    required: ['id', 'kind', 'role', 'opacity', 'fillRule', 'contours'],
    description:
      'Scene v7 path: one or more contours of L/C/A segments (`contours` 1–32, up to 256 segments in total). `fillRule` is required and is exactly `evenodd`: closed contours fill (and act as holes/parts by evenodd), open contours are stroked; `wall`/`door` paths are stroked only. `width` is allowed on any v7 path and sets the stroke width. Geometry is exact (off-grid); endpoints stay inside the grid, `C` control points may overhang, the full ellipse of each `A` segment must fit the grid. The v6 form (`points`/`closed`) and `holes` are not accepted; scene v8 adds an optional affine `matrix`.',
    properties: {
      id: PRIMITIVE_ID,
      kind: { type: 'string', enum: ['path'] },
      role: ref('ScenePrimitiveRole'),
      opacity: OPACITY,
      fillRule: { type: 'string', enum: ['evenodd'] },
      contours: {
        type: 'array',
        minItems: 1,
        maxItems: 32,
        items: ref('ScenePathContour'),
      },
      width: {
        ...WIDTH,
        description:
          'Stroke width in cells (0.1–2); default 0.24. Allowed on any v7 path.',
      },
      wallMode: WALL_MODE,
      label: LABEL,
      dash: DASH,
      dashSpacing: DASH_SPACING,
      groupId: ref('SceneGroupId'),
      matrix: ref('SceneMatrix'),
    },
    additionalProperties: false,
  },
};
