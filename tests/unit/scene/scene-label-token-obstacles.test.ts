import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import { tokenObstacleBox } from '@/components/scene/scene-token-layer';
import {
  dioramaObjects,
  dioramaTokenObstacle,
  labelBoxesCollide,
  labelBoxesOverlap,
  layoutLabels,
  toRenderModelFromRecord,
  type LabelBox,
  type LabelRequest,
  type SceneRecord,
  type SceneRenderModel,
} from '@/lib/scene';

import { ARENA_RECORD } from '@tests/support/scene-arena';
import { parseRenderedLabels } from '@tests/support/scene-label-probe';
import { OCCLUSION_RECORD } from '@tests/support/scene-occlusion';
import { TEXTURE_SHOWCASE_RECORD } from '@tests/support/scene-texture';
import { buildBridgeOverCanyon } from '@tests/support/visual-seed-scenes';

/**
 * ─── LANDMARK: LABEL × TOKEN OBSTACLES (UI-14) ────────────────────────────
 * «Gallery wall» на paper-сцене ложилась на токен GW и его кольцо HP: раскладка
 * не считала токены препятствиями, а только другие подписи. Теперь подписи
 * зон/меток обходят габарит токена (клетка/карточка + кольца) с зазором 4, а
 * если якорь попал на токен — сдвигаются минимально в первую свободную
 * сторону (вверх/вниз/вправо/влево), не шагами разводки. Подписи самих
 * токенов (приоритет 0/1) препятствия игнорируют.
 *
 * Наложение считаем с допуском 1.5 ед. viewBox: раскладка не двигает подпись
 * из-за касания < 1 ед., а разметка округляет координаты до сотых.
 */

const STAMP = {
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
  rev: 1,
};

function bridgeRecord(): SceneRecord {
  return buildBridgeOverCanyon({
    id: 'sc_BRIDGE0001',
    chapterId: 'ch_BRIDGE0001',
    pc: { memberId: 'mem_BRIDGE01', characterId: 'ch_BRIDGE001' },
    npcCharacterId: 'ch_BRIDGE002',
    ...STAMP,
  });
}

/** Наложение рамок с допуском: касание/субпиксель наложением не считаем. */
function overlapsBeyondTolerance(
  first: LabelBox,
  second: LabelBox,
  tolerance = 1.5,
): boolean {
  const overlapX =
    Math.min(first.right, second.right) - Math.max(first.left, second.left);
  const overlapY =
    Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top);
  return overlapX > tolerance && overlapY > tolerance;
}

function renderFlat(scene: SceneRenderModel, view: 'flat' | 'skew' = 'flat') {
  return renderToStaticMarkup(
    createElement(SceneSvg, { scene, view, fit: 'content', fitAspect: 4 / 3 }),
  );
}

function renderDiorama(scene: SceneRenderModel) {
  return renderToStaticMarkup(
    createElement(DioramaSvg, { scene, fit: 'content', fitAspect: 4 / 3 }),
  );
}

function flatObstacles(scene: SceneRenderModel): LabelBox[] {
  return scene.tokens.map(tokenObstacleBox);
}

function dioramaObstacles(scene: SceneRenderModel): LabelBox[] {
  return dioramaObjects(scene).flatMap((object) =>
    object.kind === 'token' ? [dioramaTokenObstacle(object)] : [],
  );
}

/** Ни одна подпись зоны/метки (не токена) не наезжает на габарит токена. */
function expectNoZoneLabelOnToken(
  markup: string,
  obstacles: readonly LabelBox[],
  surface: string,
): void {
  const labels = parseRenderedLabels(markup);
  expect(labels.length, `${surface}: подписи`).toBeGreaterThan(0);
  for (const label of labels) {
    if (label.kind === 'token') continue;
    for (const obstacle of obstacles) {
      expect(
        overlapsBeyondTolerance(label.box, obstacle),
        `${surface}: подпись «${label.text}» на токене (${JSON.stringify(label.box)} × ${JSON.stringify(obstacle)})`,
      ).toBe(false);
    }
  }
}

describe('UI-14: «Gallery wall» не наезжает на токен GW (paper showcase)', () => {
  const model = toRenderModelFromRecord(TEXTURE_SHOWCASE_RECORD);

  it('flat: Gallery wall сдвинута вверх от токена, подпись токена на месте', () => {
    const markup = renderFlat(model);
    const labels = parseRenderedLabels(markup);
    const galleryWall = labels.find((label) => label.text === 'Gallery wall');
    expect(galleryWall, 'подпись «Gallery wall»').toBeDefined();
    expect(galleryWall!.moved, 'Gallery wall сдвинута от якоря').toBe(true);
    const tokenLabel = labels.find((label) => label.text === 'Gallery Warden');
    expect(tokenLabel, 'подпись токена «Gallery Warden»').toBeDefined();
    expect(tokenLabel!.moved, 'подпись токена не трогаем').toBe(false);

    const token = model.tokens.find((item) => item.label === 'Gallery Warden');
    expect(token).toBeDefined();
    const obstacle = tokenObstacleBox(token!);
    // Токен 1×1 с HP: квадрат клетки 40 и HP-кольцо r 23.6 → половина 23.6.
    const cx = (token!.x + token!.size / 2) * 40;
    const cy = (token!.y + token!.size / 2) * 40;
    expect(obstacle.left).toBeCloseTo(cx - 23.6, 3);
    expect(obstacle.right).toBeCloseTo(cx + 23.6, 3);
    expect(obstacle.top).toBeCloseTo(cy - 23.6, 3);
    expect(obstacle.bottom).toBeCloseTo(cy + 23.6, 3);
    // Подпись над токеном: её низ не ниже верха габарита, выноска есть.
    expect(galleryWall!.box.bottom).toBeLessThanOrEqual(obstacle.top + 0.2);
    expect(galleryWall!.title ?? galleryWall!.ariaLabel).toBe('Gallery wall');
    expect(markup).toContain('data-testid="zone-label-leader"');
    expectNoZoneLabelOnToken(markup, flatObstacles(model), 'paper flat');
  });

  it('skew: та же раскладка, что у flat — Gallery wall не на токене', () => {
    const markup = renderFlat(model, 'skew');
    const labels = parseRenderedLabels(markup);
    const galleryWall = labels.find((label) => label.text === 'Gallery wall');
    expect(galleryWall?.moved).toBe(true);
    expectNoZoneLabelOnToken(markup, flatObstacles(model), 'paper skew');
  });

  it('диорама: Gallery wall над карточкой токена, каскад Boulder/Central gallery без наложений', () => {
    const markup = renderDiorama(model);
    const labels = parseRenderedLabels(markup);
    const byText = (text: string) =>
      labels.find((label) => label.text === text);
    for (const text of ['Gallery wall', 'Boulder', 'Central gallery']) {
      expect(byText(text)?.moved, `${text}: сдвинута`).toBe(true);
    }
    // Подпись токена не трогаем: препятствия действуют только на зоны/метки.
    expect(byText('Gallery Warden')?.moved).toBe(false);
    const obstacles = dioramaObstacles(model);
    // Габарит стендика GW: карточка (ширина 32, высота 40) + HP-кольцо.
    const gw = model.tokens.find((item) => item.label === 'Gallery Warden')!;
    const obstacle = dioramaTokenObstacle(
      dioramaObjects(model).find(
        (object): object is Parameters<typeof dioramaTokenObstacle>[0] =>
          object.kind === 'token' && object.id === gw.id,
      )!,
    );
    expect(obstacle.right - obstacle.left).toBeGreaterThan(60);
    expect(obstacle.bottom - obstacle.top).toBeGreaterThan(60);
    expect(obstacles.length).toBe(2);
    expectNoZoneLabelOnToken(markup, obstacles, 'paper diorama');
    expect(markup).toContain('data-testid="diorama-label-leader"');
  });
});

describe('UI-14: прочие сцены — подписи зон/меток не на токенах', () => {
  const scenes: Array<[string, SceneRecord]> = [
    ['texture', TEXTURE_SHOWCASE_RECORD],
    ['bridge', bridgeRecord()],
    ['occlusion', OCCLUSION_RECORD],
    ['arena', ARENA_RECORD],
  ];
  for (const [name, record] of scenes) {
    it(`${name}: flat и диорама`, () => {
      const model = toRenderModelFromRecord(record);
      expectNoZoneLabelOnToken(
        renderFlat(model),
        flatObstacles(model),
        `${name} flat`,
      );
      expectNoZoneLabelOnToken(
        renderDiorama(model),
        dioramaObstacles(model),
        `${name} diorama`,
      );
    });
  }
});

describe('UI-14: layoutLabels — препятствия и минимальный сдвиг', () => {
  const obstacle: LabelBox = { left: 80, right: 120, top: 80, bottom: 120 };
  const zone = (overrides: Partial<LabelRequest> = {}): LabelRequest => ({
    key: 'zone',
    text: 'Gallery wall',
    kind: 'zone',
    priority: 2,
    x: 100,
    y: 100,
    fontSize: 10,
    ...overrides,
  });
  const tokenLabel = (overrides: Partial<LabelRequest> = {}): LabelRequest => ({
    key: 'token',
    text: 'Mira Voss',
    kind: 'token',
    priority: 1,
    x: 100,
    y: 100,
    fontSize: 10,
    ...overrides,
  });

  it('без obstacles поведение прежнее: подпись остаётся на якоре', () => {
    const [without, empty] = [
      layoutLabels([zone()], { mode: 'flat' }),
      layoutLabels([zone()], { mode: 'flat', obstacles: [] }),
    ];
    expect(without[0].moved).toBe(false);
    expect(without[0].x).toBe(100);
    expect(without[0].y).toBe(100);
    expect(empty[0]).toMatchObject({ x: 100, y: 100, moved: false });
  });

  it('зона на препятствии сдвигается минимально вверх и больше не пересекает его', () => {
    const [placed] = layoutLabels([zone()], {
      mode: 'flat',
      obstacles: [obstacle],
    });
    expect(placed.moved).toBe(true);
    expect(placed.x).toBe(100);
    // Высота строки 12.5 + зазор 4: низ подписи на 4 выше верха препятствия.
    expect(placed.box.bottom).toBeCloseTo(80 - 4, 1);
    expect(labelBoxesCollide(obstacle, placed.box, 0)).toBe(false);
  });

  it('подпись токена препятствия игнорирует: остаётся на якоре', () => {
    const [placed] = layoutLabels([tokenLabel()], {
      mode: 'flat',
      obstacles: [obstacle],
    });
    expect(placed).toMatchObject({ x: 100, y: 100, moved: false });
  });

  it('касание меньше 1 ед. не повод двигать подпись (без выноски через свой текст)', () => {
    // Низ подписи (y + 6.25) чуть ниже верха препятствия: наложение 0.5 ед.
    const barely = zone({ y: 80 - 6.25 + 0.5 });
    const [placed] = layoutLabels([barely], {
      mode: 'flat',
      obstacles: [obstacle],
    });
    expect(placed.moved).toBe(false);
    expect(placed.leader).toBeNull();
  });

  it('если сверху занято, зона сдвигается вниз/вбок, но не на токен', () => {
    const blocker: LabelBox = { left: 60, right: 140, top: 40, bottom: 70 };
    const [placed] = layoutLabels([zone()], {
      mode: 'flat',
      obstacles: [obstacle, blocker],
    });
    expect(placed.moved).toBe(true);
    expect(labelBoxesCollide(obstacle, placed.box, 0)).toBe(false);
    expect(labelBoxesCollide(blocker, placed.box, 0)).toBe(false);
  });

  it('подпись не выходит за кадр ради обхода токена', () => {
    const frame = { minX: 0, minY: 0, maxX: 160, maxY: 160 };
    const [placed] = layoutLabels([zone()], {
      mode: 'flat',
      frame,
      obstacles: [obstacle],
    });
    expect(placed.box.left).toBeGreaterThanOrEqual(frame.minX - 0.01);
    expect(placed.box.right).toBeLessThanOrEqual(frame.maxX + 0.01);
    expect(placed.box.top).toBeGreaterThanOrEqual(frame.minY - 0.01);
    expect(placed.box.bottom).toBeLessThanOrEqual(frame.maxY + 0.01);
  });

  it('две подписи зон на одном препятствии расходятся, не наезжая друг на друга', () => {
    const placements = layoutLabels(
      [
        zone({ key: 'a', text: 'Zone A' }),
        zone({ key: 'b', text: 'Zone B', y: 104 }),
      ],
      { mode: 'flat', obstacles: [obstacle] },
    );
    expect(placements[0].moved).toBe(true);
    expect(placements[1].moved).toBe(true);
    expect(labelBoxesOverlap(placements[0].box, placements[1].box)).toBe(false);
    for (const placement of placements) {
      expect(labelBoxesCollide(obstacle, placement.box, 0)).toBe(false);
    }
  });
});
