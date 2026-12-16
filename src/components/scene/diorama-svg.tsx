import {
  DIORAMA_CELL_PX,
  dioramaGridPath,
  dioramaLabelAnchor,
  dioramaPrimitivePoints,
  dioramaViewBox,
  isoProject,
  SCENE_PALETTE,
  type DioramaPoint,
  type ScenePrimitive,
  type SceneRenderModel,
  type SceneShapePrimitive,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: DIORAMA SVG ────────────────────────────────────────────────
 * ТВ-диорама: изометрическая проекция пола, сетки, воды/опасности/декора и
 * подписей поверх геометрии. Компонент чистый и получает только
 * `SceneRenderModel` из allowlist-вида: токены/стены/двери подключаются на
 * следующих этапах, а `SceneSvg` редактора и галереи остаётся нетронутым.
 * Карта — контент, поэтому цвета берутся из `SCENE_PALETTE`, а не из темы.
 */

const CELL = DIORAMA_CELL_PX;
const LABEL_SIZE = CELL * 0.3;
const ZONE_LABEL_SIZE = CELL * 0.26;

interface DioramaSvgProps {
  scene: SceneRenderModel;
  className?: string;
}

interface FloorStyle {
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  dashArray?: string;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function pointString(points: DioramaPoint[]): string {
  return points.map((point) => `${round(point.x)},${round(point.y)}`).join(' ');
}

function pathString(points: DioramaPoint[], close: boolean): string {
  const commands = points.map(
    (point, index) =>
      `${index === 0 ? 'M' : 'L'} ${round(point.x)} ${round(point.y)}`,
  );
  return `${commands.join(' ')}${close ? ' Z' : ''}`;
}

/**
 * Стиль пола/зоны повторяет плоский `SceneSvg`: заливка по роли, пунктир у
 * hazard и явного `dash`, толщина линии — из примитива или по умолчанию.
 * Стены и двери сюда не попадают: у них будет своя экструзия/слой.
 */
function floorStyle(primitive: ScenePrimitive): FloorStyle {
  if (primitive.kind === 'label') return { fill: 'none' };
  const { role } = primitive;
  const fill =
    role === 'water'
      ? SCENE_PALETTE.water
      : role === 'hazard'
        ? SCENE_PALETTE.hazard
        : role === 'decor'
          ? SCENE_PALETTE.decor
          : SCENE_PALETTE.floor;
  const strokeColor =
    role === 'hazard'
      ? SCENE_PALETTE.hazardEdge
      : role === 'water'
        ? SCENE_PALETTE.water
        : SCENE_PALETTE.floor;
  const width =
    CELL * (primitive.kind === 'polyline' ? (primitive.width ?? 0.24) : 0.24);
  const customDash = primitive.dash === true;
  const dashed = customDash || role === 'hazard';
  if (primitive.kind === 'polyline') {
    return {
      fill: 'none',
      stroke: strokeColor,
      strokeWidth: width,
      ...(customDash
        ? {
            dashArray: `${round(width * (primitive.dashSpacing ?? 2))} ${round(width * (primitive.dashSpacing ?? 2))}`,
          }
        : dashed
          ? { dashArray: `${round(CELL * 0.18)} ${round(CELL * 0.14)}` }
          : {}),
    };
  }
  if (!dashed) return { fill };
  return {
    fill,
    stroke: strokeColor,
    strokeWidth: width,
    dashArray: customDash
      ? `${round(width * (primitive.dashSpacing ?? 2))} ${round(width * (primitive.dashSpacing ?? 2))}`
      : `${round(CELL * 0.18)} ${round(CELL * 0.14)}`,
  };
}

function isFloorPrimitive(
  primitive: ScenePrimitive,
): primitive is SceneShapePrimitive {
  // `label` — отдельный верхний слой; стены и двери — этап 2. В этапе 1
  // диорама рисует только пол/воду/опасность/декор.
  return (
    primitive.kind !== 'label' &&
    primitive.role !== 'wall' &&
    primitive.role !== 'door'
  );
}

function FloorPrimitive({ primitive }: { primitive: ScenePrimitive }) {
  if (!isFloorPrimitive(primitive)) return null;
  const style = floorStyle(primitive);
  const paint = {
    fill: style.fill,
    ...(style.stroke === undefined ? {} : { stroke: style.stroke }),
    ...(style.strokeWidth === undefined
      ? {}
      : { strokeWidth: style.strokeWidth }),
    ...(style.dashArray === undefined
      ? {}
      : { strokeDasharray: style.dashArray }),
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    opacity: primitive.opacity,
  };
  const points = dioramaPrimitivePoints(primitive);

  let shape: React.ReactNode;
  if (primitive.kind === 'polyline') {
    shape = <polyline points={pointString(points)} {...paint} />;
  } else if (primitive.kind === 'polygon' && primitive.holes?.length) {
    const d = [
      pathString(points, true),
      ...primitive.holes.map((hole) =>
        pathString(
          hole.map((point) => isoProject(point.x, point.y)),
          true,
        ),
      ),
    ].join(' ');
    shape = <path d={d} fillRule="evenodd" {...paint} />;
  } else {
    shape = <polygon points={pointString(points)} {...paint} />;
  }

  return (
    <g
      data-primitive-id={primitive.id}
      data-primitive-kind={primitive.kind}
      data-primitive-role={primitive.role}
    >
      {shape}
    </g>
  );
}

interface DioramaLabel {
  key: string;
  text: string;
  x: number;
  y: number;
  fontSize: number;
  fontWeight: number;
  letterSpacing?: number;
  fill: string;
  opacity: number;
}

function collectLabels(scene: SceneRenderModel): DioramaLabel[] {
  const labels: DioramaLabel[] = [];
  for (const primitive of scene.primitives) {
    if (primitive.kind === 'label') {
      const anchor = dioramaLabelAnchor(primitive);
      if (!anchor) continue;
      labels.push({
        key: `label-${primitive.id}`,
        text: primitive.text,
        x: anchor.x,
        y: anchor.y,
        fontSize: LABEL_SIZE * (primitive.size ?? 1),
        fontWeight: 700,
        letterSpacing: CELL * 0.04 * (primitive.size ?? 1),
        fill: SCENE_PALETTE.markerLabel,
        opacity: primitive.opacity,
      });
      continue;
    }
    if (
      !primitive.label ||
      primitive.role === 'wall' ||
      primitive.role === 'door'
    ) {
      continue;
    }
    const anchor = dioramaLabelAnchor(primitive);
    if (!anchor) continue;
    labels.push({
      key: `zone-${primitive.id}`,
      text: primitive.label,
      x: anchor.x,
      y: anchor.y,
      fontSize: ZONE_LABEL_SIZE,
      fontWeight: 600,
      fill: SCENE_PALETTE.zoneLabel,
      opacity: 1,
    });
  }
  return labels;
}

export function DioramaSvg({ scene, className }: DioramaSvgProps) {
  const isPaper = scene.background === 'paper';
  const baseFill =
    scene.background === 'none'
      ? 'transparent'
      : isPaper
        ? SCENE_PALETTE.paperBase
        : SCENE_PALETTE.mapBase;
  const gridColor = isPaper ? SCENE_PALETTE.gridOnPaper : SCENE_PALETTE.grid;
  const labels = collectLabels(scene);
  const mapCorners = [
    isoProject(0, 0),
    isoProject(scene.grid.cols, 0),
    isoProject(scene.grid.cols, scene.grid.rows),
    isoProject(0, scene.grid.rows),
  ];

  return (
    <svg
      viewBox={dioramaViewBox(scene)}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={scene.name}
      data-testid="diorama-svg"
      data-view="diorama"
      data-scene-id={scene.id}
      className={cn(
        'pointer-events-none block h-full w-full select-none',
        className,
      )}
    >
      <g data-layer="base">
        <polygon
          data-testid="diorama-base"
          points={pointString(mapCorners)}
          fill={baseFill}
        />
        <path
          data-testid="diorama-grid"
          d={dioramaGridPath(scene.grid.cols, scene.grid.rows)}
          fill="none"
          stroke={gridColor}
          strokeOpacity={isPaper ? 0.14 : 0.06}
          strokeWidth={1}
        />
      </g>
      <g data-layer="floor">
        {scene.primitives.filter(isFloorPrimitive).map((primitive) => (
          <FloorPrimitive key={primitive.id} primitive={primitive} />
        ))}
      </g>
      <g data-layer="labels">
        {labels.map((label) => (
          <text
            key={label.key}
            x={round(label.x)}
            y={round(label.y)}
            fontSize={round(label.fontSize)}
            fontWeight={label.fontWeight}
            letterSpacing={
              label.letterSpacing === undefined
                ? undefined
                : round(label.letterSpacing)
            }
            fill={label.fill}
            opacity={label.opacity}
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {label.text}
          </text>
        ))}
      </g>
    </svg>
  );
}
