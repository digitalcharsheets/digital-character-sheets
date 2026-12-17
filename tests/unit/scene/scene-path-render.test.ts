import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { SceneSvg } from '@/components/scene/scene-svg';
import {
  makePath,
  primitiveBounds,
  SCENE_CELL_PX,
  SCENE_PALETTE,
  toRenderModelFromDisplayScene,
  toRenderModelFromRecord,
  type ScenePoint,
  type ScenePrimitive,
  type SceneRecord,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

/**
 * Кривая в плоской карте и скосе: плавный `<path d="M … C …">` вместо
 * ломаной, заливка замкнутой ролью, обводка/толщина/пунктир открытой,
 * подписи, рамка выделения и независимость рендера от `groupId`.
 */

const point = (x: number, y: number): ScenePoint => ({ x, y });
const GRID = TEST_SCENE_GRID;

const FLOOR_CLOSED = makePath(
  GRID,
  [point(2, 2), point(8, 2), point(8, 8), point(2, 8)],
  { role: 'floor', closed: true, label: 'Остров' },
);
const WALL_CLOSED = {
  ...makePath(GRID, [point(10, 2), point(14, 2), point(14, 6), point(10, 6)], {
    role: 'wall',
    closed: true,
  }),
  dash: true,
  dashSpacing: 3,
};
const WALL_OPEN = {
  ...makePath(GRID, [point(2, 10), point(8, 11), point(12, 10)], {
    role: 'wall',
    closed: false,
    width: 0.5,
  }),
  dash: true,
  dashSpacing: 2,
};
const DOOR_OPEN = makePath(GRID, [point(14, 10), point(20, 10)], {
  role: 'door',
  closed: false,
  width: 0.2,
});
const HAZARD_CLOSED = {
  ...makePath(GRID, [point(16, 2), point(22, 2), point(19, 6)], {
    role: 'hazard',
    closed: true,
  }),
  dash: true,
  dashSpacing: 4,
};
const DECOR_OPEN = makePath(GRID, [point(14, 13), point(20, 13)], {
  role: 'decor',
  closed: false,
  width: 0.4,
});

const PRIMITIVES: ScenePrimitive[] = [
  FLOOR_CLOSED,
  WALL_CLOSED,
  WALL_OPEN,
  DOOR_OPEN,
  HAZARD_CLOSED,
  DECOR_OPEN,
  {
    id: 'sp_LABEL00001',
    kind: 'label',
    x: 4,
    y: 14,
    text: 'Метка группы',
    opacity: 1,
    groupId: 'grp_0123456789',
  },
];

function model(primitives: ScenePrimitive[] = PRIMITIVES) {
  return toRenderModelFromRecord(makeTestScene({ primitives }));
}

function flat(
  primitives: ScenePrimitive[] = PRIMITIVES,
  view: 'flat' | 'skew' = 'flat',
): string {
  return renderToStaticMarkup(
    createElement(SceneSvg, { scene: model(primitives), view }),
  );
}

/** Фрагмент разметки от маркера до закрывающего `</g>` его группы. */
function block(markup: string, marker: string): string {
  const start = markup.indexOf(marker);
  if (start < 0) throw new Error(`фрагмент ${marker} не найден`);
  const end = markup.indexOf('</g>', start);
  if (end < 0) throw new Error(`закрытие ${marker} не найдено`);
  return markup.slice(start, end + 4);
}

function flatBlock(id: string): string {
  return block(flat(), `data-primitive-id="${id}"`);
}

function svgD(markup: string): string {
  const match = /<path d="([^"]+)"/u.exec(markup);
  if (!match) throw new Error('path d не найден');
  return match[1];
}

describe('flat/skew: path рисуется плавным SVG path', () => {
  it('отдаёт data-primitive-id/kind="path" и C-команды в пикселях viewBox', () => {
    expect(flat()).toContain(
      `data-primitive-id="${FLOOR_CLOSED.id}" data-primitive-kind="path"`,
    );
    const closed = flatBlock(FLOOR_CLOSED.id);
    const d = svgD(closed);
    // Первая опорная точка (2;2) → (80;80) px, дальше кубические Безье.
    expect(d.startsWith(`M ${2 * SCENE_CELL_PX} ${2 * SCENE_CELL_PX} C `)).toBe(
      true,
    );
    expect(d.endsWith(' Z')).toBe(true);
    expect(d.match(/C /gu)).toHaveLength(4);
    // Замкнутая floor-кривая заливается ролью и не обводится.
    expect(closed).toContain(`fill="${SCENE_PALETTE.floor}"`);
    expect(closed).not.toContain('stroke="');

    const open = flatBlock(WALL_OPEN.id);
    const openD = svgD(open);
    expect(openD.endsWith(' Z')).toBe(false);
    expect(openD.match(/C /gu)).toHaveLength(2);
  });

  it('замкнутая wall-кривая — контур с dash, открытая — stroke с width', () => {
    const wallClosed = flatBlock(WALL_CLOSED.id);
    expect(wallClosed).toContain('fill="none"');
    expect(wallClosed).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    // Толщина закрытой фигуры — 0.24 клетки (9.6 px), dash 9.6 × 3.
    expect(wallClosed).toContain('stroke-width="9.6"');
    expect(wallClosed).toContain('stroke-dasharray="28.8 28.8"');

    const wallOpen = flatBlock(WALL_OPEN.id);
    expect(wallOpen).toContain('fill="none"');
    expect(wallOpen).toContain(`stroke="${SCENE_PALETTE.wallEdge}"`);
    // Открытая кривая: width 0.5 → 20 px, dash 20 × 2.
    expect(wallOpen).toContain('stroke-width="20"');
    expect(wallOpen).toContain('stroke-dasharray="40 40"');
  });

  it('роли door/hazard/decor работают для кривой по общим правилам', () => {
    const door = flatBlock(DOOR_OPEN.id);
    expect(door).toContain('fill="none"');
    expect(door).toContain(`stroke="${SCENE_PALETTE.doorEdge}"`);
    // Толщина 0.2 клетки → 8 px; пунктир по роли.
    expect(door).toContain('stroke-width="8"');
    expect(door).toContain('stroke-dasharray="7.2 5.6"');

    const hazard = flatBlock(HAZARD_CLOSED.id);
    expect(hazard).toContain(`fill="${SCENE_PALETTE.hazard}"`);
    expect(hazard).toContain(`stroke="${SCENE_PALETTE.hazardEdge}"`);
    // 9.6 × dashSpacing 4.
    expect(hazard).toContain('stroke-dasharray="38.4 38.4"');

    const decor = flatBlock(DECOR_OPEN.id);
    expect(decor).toContain('fill="none"');
    expect(decor).toContain(`stroke="${SCENE_PALETTE.decor}"`);
    expect(decor).toContain('stroke-width="16"');
    expect(decor).not.toContain('stroke-dasharray');
  });

  it('подпись зоны кривой и метка в группе остаются в слое подписей', () => {
    const markup = flat();
    const labels = markup.slice(markup.indexOf('data-layer="labels"'));
    expect(labels).toContain('data-label-kind="zone"');
    expect(labels).toContain('>Остров</text>');
    expect(labels).toContain('data-primitive-id="sp_LABEL00001"');
    expect(labels).toContain('>Метка группы</text>');
  });

  it('скос рисует ту же кривую под матрицей', () => {
    const skew = flat(PRIMITIVES, 'skew');
    expect(skew).toContain('data-view="skew"');
    expect(skew).toContain(`transform="${'matrix'}`);
    expect(skew).toContain(svgD(flatBlock(FLOOR_CLOSED.id)));
  });

  it('выделение и hover-обвязка не ломаются: рамка по сэмплам кривой', () => {
    const markup = renderToStaticMarkup(
      createElement(SceneSvg, {
        scene: model(),
        selectedPrimitiveIds: [FLOOR_CLOSED.id, WALL_OPEN.id],
      }),
    );
    const selection = markup.slice(
      markup.indexOf('data-testid="primitive-selection"'),
    );
    expect(selection).toContain('data-testid="primitive-selection"');
    const bounds = primitiveBounds(FLOOR_CLOSED);
    const pad = SCENE_CELL_PX * 0.12;
    expect(markup).toContain(`x="${bounds.x * SCENE_CELL_PX - pad}"`);
    expect(markup).toContain(
      `width="${Math.max(SCENE_CELL_PX * 0.2, bounds.w * SCENE_CELL_PX + pad * 2)}"`,
    );
    // Рамок ровно по числу выбранных примитивов.
    expect(markup.match(/data-testid="primitive-selection"/gu)).toHaveLength(2);
  });
});

describe('render-model и groupId', () => {
  it('path проходит через адаптер записи без потери полей', () => {
    const rendered = model();
    expect(rendered.primitives).toHaveLength(PRIMITIVES.length);
    const path = rendered.primitives.find(
      (primitive) => primitive.id === WALL_OPEN.id,
    );
    expect(path).toMatchObject({
      kind: 'path',
      closed: false,
      width: 0.5,
      dash: true,
      dashSpacing: 2,
    });
    expect(
      rendered.primitives.find((primitive) => primitive.id === FLOOR_CLOSED.id),
    ).toMatchObject({ points: FLOOR_CLOSED.points, closed: true });
  });

  it('path проходит и через allowlist-адаптер (display view)', () => {
    const allowlist = toRenderModelFromDisplayScene({
      id: 'sc_AAAAAAAAAA',
      name: 'Тест',
      grid: GRID,
      background: 'stone-dark',
      primitives: [FLOOR_CLOSED, WALL_OPEN],
      tokens: [],
      rev: 1,
    });
    expect(allowlist.primitives.map((primitive) => primitive.kind)).toEqual([
      'path',
      'path',
    ]);
    expect(allowlist.primitives[0]).toMatchObject({ closed: true });
    expect(allowlist.primitives[1]).toMatchObject({
      closed: false,
      width: 0.5,
    });
  });

  it('groupId не влияет на разметку flat и skew', () => {
    const plain = PRIMITIVES.map((primitive) => {
      if (primitive.kind === 'label') {
        const { groupId: _g, ...rest } = primitive;
        return rest;
      }
      return primitive;
    }) as ScenePrimitive[];
    const grouped = PRIMITIVES;
    expect(flat(grouped)).toBe(flat(plain));
    expect(flat(grouped, 'skew')).toBe(flat(plain, 'skew'));
  });

  it('пустая и вырожденная кривая не роняют рендер', () => {
    const empty = makePath(GRID, [], { role: 'wall', closed: false });
    const single = makePath(GRID, [point(3, 3)], {
      role: 'wall',
      closed: false,
    });
    const record: SceneRecord = makeTestScene({
      primitives: [empty, single],
    });
    const markup = renderToStaticMarkup(
      createElement(SceneSvg, {
        scene: toRenderModelFromRecord(record),
      }),
    );
    expect(markup).toContain(`data-primitive-id="${empty.id}"`);
    expect(markup).toContain(`data-primitive-id="${single.id}"`);
  });
});
