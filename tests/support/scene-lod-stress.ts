import type {
  SceneArcPrimitive,
  ScenePathPrimitive,
  ScenePrimitive,
  SceneRecord,
  SceneShapePrimitive,
} from '@/lib/scene';

type SceneEllipsePrimitive = Extract<SceneShapePrimitive, { kind: 'ellipse' }>;

/**
 * ─── LANDMARK: LOD STRESS FIXTURE ─────────────────────────────────────────
 * Синтетическая стресс-сцена для замеров LOD: 240 фигур на сетке 24×24,
 * среди них эллипсы пола и стен, дуги и `path`-кривые разных размеров.
 * Тяжёлая часть — стены-эллипсы (180 из 240): каждая превращается в призмы
 * рёбер и кубы вершин, поэтому именно их число сэмплов определяет узлы и
 * время диорамы. Остальные 60 — 20 эллипсов пола, 20 стен-дуг и 20
 * стен-кривых: они держат в замере кривые, но не размывают эффект LOD.
 *
 * Фикстура намеренно не проходит лимит точек сохранения сцены (`ellipse`
 * стоит 4 точки, а 160 эллипсов — 640): это стенд рендера, а не
 * пользовательская сцена. Данные детерминированы: позиции, размеры и углы
 * зависят только от индекса, без времени и случайности.
 */

export const STRESS_GRID = {
  cols: 24,
  rows: 24,
  unit: 'ft',
  size: 5,
} as const;

export const STRESS_SCENE_ID = 'sc_LODSTRESS1';
export const STRESS_SCENE_NAME = 'LOD stress';

/** Позиция фигуры на решётке 16×15: шаг 1.4/1.5 клетки, поля по 1 клетке. */
function lattice(index: number): { x: number; y: number } {
  const col = index % 16;
  const row = Math.floor(index / 16);
  return {
    x: Math.round((1 + col * 1.4) * 100) / 100,
    y: Math.round((1 + row * 1.5) * 100) / 100,
  };
}

function stressId(kind: 'e' | 'a' | 'p', index: number): string {
  return `sp_${kind.toUpperCase()}${String(index).padStart(9, '0')}`;
}

/**
 * Раскладка по индексу: 180 стен-эллипсов, 20 эллипсов пола, 20 стен-дуг и
 * 20 стен-`path`. У стен-эллипсов разные полуоси (0,45…1,35), чтобы
 * адаптивный шаг давал разное число сэмплов; дуги и кривые — стены, чтобы
 * в замере были и криволинейные экструзии.
 */
function buildPrimitives(): ScenePrimitive[] {
  const primitives: ScenePrimitive[] = [];
  for (let index = 0; index < 240; index += 1) {
    const { x, y } = lattice(index);
    const bucket = index % 12;
    if (bucket <= 8) {
      // Стена-эллипс: r 0,45…1,35 клетки; контур в сетке (позиция 1…22).
      const rx = 0.45 + 0.15 * (index % 7);
      const ry = 0.45 + 0.1 * ((index * 3) % 6);
      const wall: SceneEllipsePrimitive = {
        id: stressId('e', index),
        kind: 'ellipse',
        role: 'wall',
        opacity: 1,
        cx: x,
        cy: y,
        rx,
        ry,

        wallMode: 'line',
      };
      primitives.push(wall);
      continue;
    }
    if (bucket === 9) {
      // Эллипс пола/декора: без экструзии, один полигон в разметке.
      const rx = 0.5 + 0.2 * (index % 5);
      const ry = 0.4 + 0.15 * ((index * 3) % 4);
      const floor: SceneEllipsePrimitive = {
        id: stressId('e', index),
        kind: 'ellipse',
        role: index % 2 === 0 ? 'floor' : 'decor',
        opacity: 1,
        cx: x,
        cy: y,
        rx,
        ry,
      };
      primitives.push(floor);
      continue;
    }
    if (bucket === 10) {
      // Открытая стеновая дуга: 110…240°.
      const rx = 0.75 + 0.2 * ((index * 3) % 4);
      const ry = 0.6 + 0.15 * ((index * 5) % 3);
      const start = 10 + ((index * 13) % 80);
      const sweep = 110 + ((index * 17) % 130);
      const arc: SceneArcPrimitive = {
        id: stressId('a', index),
        kind: 'arc',
        role: 'wall',
        opacity: 1,
        cx: x,
        cy: y,
        rx,
        ry,
        start,
        end: start + sweep,
        closed: false,
        width: 0.24,
      };
      primitives.push(arc);
      continue;
    }
    // Открытая стеновая C-кривая (одна дуга Безье на контур).
    const scale = 0.6 + 0.15 * ((index * 3) % 4);
    const path: ScenePathPrimitive = {
      id: stressId('p', index),
      kind: 'path',
      role: 'wall',
      opacity: 1,
      fillRule: 'evenodd',
      contours: [
        {
          closed: false,
          start: { x: x - scale, y },
          segments: [
            {
              type: 'C',
              c1x: x - scale,
              c1y: y - scale * 1.8,
              c2x: x + scale,
              c2y: y - scale * 1.8,
              x: x + scale,
              y,
            },
          ],
        },
      ],
      width: 0.24,
    };
    primitives.push(path);
  }
  return primitives;
}

export const STRESS_PRIMITIVES: ScenePrimitive[] = buildPrimitives();

/** Ожидаемый состав: по нему тест держит, что стресс не выродился. */
export const STRESS_EXPECTED = {
  figures: 240,
  wallEllipses: 180,
  floorEllipses: 20,
  arcs: 20,
  paths: 20,
} as const;

export const STRESS_RECORD: SceneRecord = {
  v: 12,
  id: STRESS_SCENE_ID,
  name: STRESS_SCENE_NAME,
  grid: { ...STRESS_GRID },
  background: 'stone-dark',
  texture: 'off',
  primitives: STRESS_PRIMITIVES,
  tokens: [],
  visibleToPlayers: true,
  rev: 1,
  createdAt: '2026-12-19T00:00:00.000Z',
  updatedAt: '2026-12-19T00:00:00.000Z',
};
