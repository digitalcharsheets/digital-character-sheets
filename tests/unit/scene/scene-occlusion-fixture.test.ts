import { describe, expect, it } from 'vitest';

import {
  dioramaObjects,
  parseScenePatch,
  parseSceneValue,
  SCENE_LIMITS,
  scenePointCount,
  sceneWithinLimits,
  toRenderModelFromRecord,
  type DioramaTokenObject,
  type DioramaWallObject,
  type ScenePrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  OCCLUSION_PRIMITIVE_IDS as ID,
  OCCLUSION_EXPECTED,
  OCCLUSION_GRID,
  OCCLUSION_PATCH,
  OCCLUSION_RECORD,
  OCCLUSION_SCENE_ID,
  OCCLUSION_SCENE_NAME,
  OCCLUSION_TOKEN_IDS as TK,
} from '@tests/support/scene-occlusion';

/**
 * ─── LANDMARK: OCCLUSION FIXTURE CONTRACT ─────────────────────────────────
 * Фикстура проверяется строгим парсером и фактической проекцией диорамы:
 * перекрытие считается по `dioramaObjects`, поэтому правка координат не
 * сделает visual-сценарий «зелёным» без стены перед токеном и стопки.
 */

type Rect = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };

const parsed = parseSceneValue(OCCLUSION_RECORD, new Set(), true);
const model = toRenderModelFromRecord(parsed);
const objects = dioramaObjects(model);
const shapes = parsed.primitives.filter(
  (primitive): primitive is SceneShapePrimitive => primitive.kind !== 'label',
);
const byId = (id: string): ScenePrimitive => {
  const found = parsed.primitives.find((primitive) => primitive.id === id);
  if (!found) throw new Error(`нет примитива ${id}`);
  return found;
};
const tokenObject = (id: string): DioramaTokenObject => {
  const found = objects.find(
    (object): object is DioramaTokenObject =>
      object.kind === 'token' && object.id === id,
  );
  if (!found) throw new Error(`нет стендика ${id}`);
  return found;
};
const wallObjects = objects.filter(
  (object): object is DioramaWallObject => object.kind === 'wall',
);
const half = (value: number) => Number.isInteger(value * 2);

function pointInPolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/** Доля площади прямоугольника, покрытая объединением полигонов (сетка проб). */
function coveredRatio(rect: Rect, faces: Point[][], steps = 24): number {
  let hit = 0;
  for (let ix = 0; ix < steps; ix += 1) {
    for (let iy = 0; iy < steps; iy += 1) {
      const point = {
        x: rect.x + ((ix + 0.5) * rect.width) / steps,
        y: rect.y + ((iy + 0.5) * rect.height) / steps,
      };
      if (faces.some((face) => pointInPolygon(point, face))) hit += 1;
    }
  }
  return hit / (steps * steps);
}

describe('фикстура «Twilight wharf»: схема, лимиты и PATCH', () => {
  it('проходит строгий parseSceneValue и укладывается в лимиты', () => {
    expect(parsed).toMatchObject({
      v: 9,
      id: OCCLUSION_SCENE_ID,
      name: OCCLUSION_SCENE_NAME,
      background: 'stone-dark',
      texture: 'off',
      visibleToPlayers: true,
    });
    expect(parsed.grid).toEqual({ cols: 16, rows: 12, unit: 'ft', size: 5 });
    expect(parsed.primitives).toHaveLength(5);
    expect(parsed.tokens).toHaveLength(7);
    // Три прямоугольника (пол, стена, ящики) по четыре точки; метки без точек.
    expect(scenePointCount(parsed)).toBe(12);
    // sceneWithinLimits проверяет и число примитивов/токенов, и сумму точек.
    expect(sceneWithinLimits(parsed)).toBe(true);
    expect(scenePointCount(parsed)).toBeLessThanOrEqual(
      SCENE_LIMITS.totalPointsPerScene,
    );
  });

  it('PATCH-тело сериализуется в ту же запись', () => {
    const body = JSON.parse(JSON.stringify(OCCLUSION_PATCH)) as Record<
      string,
      unknown
    >;
    const patch = parseScenePatch(body, OCCLUSION_GRID);
    expect(patch).toMatchObject({
      name: OCCLUSION_SCENE_NAME,
      grid: OCCLUSION_GRID,
      background: 'stone-dark',
      visibleToPlayers: true,
    });
    expect(patch.primitives).toEqual(parsed.primitives);
    expect(patch.tokens).toEqual(parsed.tokens);
    expect(patch.initiative).toEqual(parsed.initiative);
  });
});

describe('фикстура «Twilight wharf»: роли, метки и сетка 0.5', () => {
  it('пол, стена-экран, декор и подписи зон на месте', () => {
    expect([...new Set(shapes.map((shape) => shape.role))].sort()).toEqual([
      'decor',
      'floor',
      'wall',
    ]);
    expect(
      [...new Set(parsed.primitives.map((primitive) => primitive.kind))].sort(),
    ).toEqual(['label', 'rect']);
    expect(byId(ID.floor)).toMatchObject({ role: 'floor', w: 16, h: 12 });
    // Стена — прямоугольник вплотную к югу от токена (5;4): северная грань
    // y=5 поднимается на клетку и перекрывает его карточку в диораме.
    expect(byId(ID.wallScreen)).toMatchObject({
      kind: 'rect',
      role: 'wall',
      opacity: 0.95,
      x: 4,
      y: 5,
      w: 4,
      h: 1,
    });
    expect(byId(ID.crates)).toMatchObject({
      role: 'decor',
      opacity: 0.9,
      label: 'Crates',
    });
    const labels = parsed.primitives.filter(
      (primitive) => primitive.kind === 'label',
    );
    const labelTexts = labels.map((label) =>
      label.kind === 'label' ? label.text : '',
    );
    expect(labelTexts).toEqual(['TWILIGHT WHARF', 'Covered lane']);
    const texts = new Set([...labelTexts, ...shapes.map((s) => s.label ?? '')]);
    for (const text of OCCLUSION_EXPECTED.zoneTexts) {
      expect(texts.has(text), `метка «${text}» потерялась`).toBe(true);
    }
  });

  it('координаты на сетке 0.5, id детерминированы и уникальны', () => {
    for (const shape of shapes) {
      if (shape.kind !== 'rect') continue;
      for (const field of ['x', 'y', 'w', 'h'] as const) {
        expect(half(shape[field]), `${shape.id}.${field}`).toBe(true);
      }
      expect(shape.x).toBeGreaterThanOrEqual(0);
      expect(shape.y).toBeGreaterThanOrEqual(0);
      expect(shape.x + shape.w).toBeLessThanOrEqual(OCCLUSION_GRID.cols);
      expect(shape.y + shape.h).toBeLessThanOrEqual(OCCLUSION_GRID.rows);
    }
    for (const primitive of parsed.primitives) {
      if (primitive.kind !== 'label') continue;
      expect(half(primitive.x) && half(primitive.y), primitive.id).toBe(true);
    }
    for (const token of parsed.tokens) {
      expect(half(token.x) && half(token.y), token.id).toBe(true);
      expect(token.x).toBeGreaterThanOrEqual(0);
      expect(token.y).toBeGreaterThanOrEqual(0);
      expect(token.x).toBeLessThanOrEqual(OCCLUSION_GRID.cols - token.size);
      expect(token.y).toBeLessThanOrEqual(OCCLUSION_GRID.rows - token.size);
    }
    const idPattern = /^(?:sc|sp|tk)_[0-9A-HJKMNP-TV-Z]{10}$/;
    const ids = [
      OCCLUSION_SCENE_ID,
      ...parsed.primitives.map((primitive) => primitive.id),
      ...parsed.tokens.map((token) => token.id),
    ];
    expect(ids.filter((id) => !idPattern.test(id))).toEqual([]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('фикстура «Twilight wharf»: перекрытие в диораме', () => {
  it('стена впереди токена и реально перекрывает его карточку', () => {
    const token = tokenObject(TK.behindWall);
    expect(token.depth).toBe(10);
    const center = { x: token.token.x + 0.5, y: token.token.y + 0.5 };
    const wall = byId(ID.wallScreen) as Extract<
      SceneShapePrimitive,
      { kind: 'rect' }
    >;
    // Стена южнее токена (камера смотрит на +x/+y) и накрывает его по X.
    expect(wall.y).toBeGreaterThan(center.y);
    expect(wall.x).toBeLessThanOrEqual(center.x);
    expect(wall.x + wall.w).toBeGreaterThanOrEqual(center.x);
    // Бокс, перекрывающий карточку, обязан быть глубже токена: иначе стена
    // оказалась бы позади и ничего не загораживала.
    const covering = wallObjects.filter(
      (object) =>
        coveredRatio(
          token.geometry.card,
          object.faces.map((face) => face.points),
        ) >= 0.4,
    );
    expect(covering.length).toBeGreaterThan(0);
    expect(Math.max(...covering.map((object) => object.depth))).toBeGreaterThan(
      token.depth,
    );
    const wallFaces = wallObjects.flatMap((object) =>
      object.faces.map((face) => face.points),
    );
    // Карточка стендика перекрыта больше чем наполовину.
    expect(coveredRatio(token.geometry.card, wallFaces)).toBeGreaterThanOrEqual(
      0.5,
    );
  });

  it('стопка (9;8) и (9.5;8): передний глубже и перекрывает заднего', () => {
    const back = tokenObject(TK.overlapBack);
    const front = tokenObject(TK.overlapFront);
    expect(front.depth).toBeGreaterThan(back.depth);
    // Карточка переднего перекрывает ~34% карточки заднего (сетка проб).
    const card = front.geometry.card;
    const frontCard = [
      { x: card.x, y: card.y },
      { x: card.x + card.width, y: card.y },
      { x: card.x + card.width, y: card.y + card.height },
      { x: card.x, y: card.y + card.height },
    ];
    expect(
      coveredRatio(back.geometry.card, [frontCard]),
    ).toBeGreaterThanOrEqual(0.3);
    // В мировых координатах токены перекрываются на 0.5×1 клетки: у заднего
    // остаётся видимый левый край для наведения в GM-RUN.
    expect(
      Math.min(back.token.x + 1, front.token.x + 1) -
        Math.max(back.token.x, front.token.x),
    ).toBe(0.5);
    expect(
      Math.min(back.token.y + 1, front.token.y + 1) -
        Math.max(back.token.y, front.token.y),
    ).toBe(1);
    // Скрытый токен не попадает в диораму, остальные видимые — на месте и
    // строго в порядке глубины (painter order).
    const dioramaTokenIds = objects
      .filter((object) => object.kind === 'token')
      .map((object) => object.id);
    expect(dioramaTokenIds).toEqual(OCCLUSION_EXPECTED.dioramaTokenOrder);
    expect(dioramaTokenIds).not.toContain(OCCLUSION_EXPECTED.hiddenTokenId);
    // Порядок плоской карты: по нижней кромке, затем по центру. Стопка
    // рисуется задний → передний, иначе передний не перекрыл бы заднего.
    const flatOrder = [...parsed.tokens]
      .sort(
        (left, right) =>
          left.y + left.size - (right.y + right.size) ||
          left.x + left.size / 2 - (right.x + right.size / 2) ||
          left.id.localeCompare(right.id),
      )
      .map((token) => token.id);
    expect(flatOrder).toEqual(OCCLUSION_EXPECTED.gmFlatTokenOrder);
    expect(flatOrder.slice(0, -1)).toEqual(OCCLUSION_EXPECTED.flatTokenOrder);
  });
});

describe('фикстура «Twilight wharf»: токены, HP и инициатива', () => {
  it('PC, NPC, враги, скрытый токен, showHp:false и ручные HP', () => {
    const tokens = parsed.tokens;
    expect(tokens.map((token) => token.kind)).toEqual([
      'pc',
      'npc',
      'enemy',
      'enemy',
      'enemy',
      'enemy',
      'enemy',
    ]);
    expect(tokens.filter((token) => token.visible)).toHaveLength(
      OCCLUSION_EXPECTED.visibleTokenIds.length,
    );
    const hidden = tokens.filter((token) => !token.visible);
    expect(hidden).toHaveLength(1);
    expect(hidden[0]).toMatchObject({
      id: OCCLUSION_EXPECTED.hiddenTokenId,
      kind: 'enemy',
      label: OCCLUSION_EXPECTED.hiddenTokenLabel,
      showHp: true,
    });
    expect(tokens.map((token) => token.id)).toEqual(
      OCCLUSION_EXPECTED.gmTokenIds,
    );
    const noHp = tokens.filter((token) => !token.showHp);
    expect(noHp).toHaveLength(1);
    expect(noHp[0]).toMatchObject({
      id: OCCLUSION_EXPECTED.noHpTokenId,
      label: OCCLUSION_EXPECTED.noHpTokenLabel,
      visible: true,
      manualVitals: { current: 5, max: 10 },
    });
    for (const token of tokens) {
      const vitals = token.manualVitals;
      expect(vitals, `виталии ${token.id}`).toBeDefined();
      expect(Number.isInteger(vitals!.current)).toBe(true);
      expect(Number.isInteger(vitals!.max)).toBe(true);
      expect(vitals!.current).toBeGreaterThanOrEqual(0);
      expect(vitals!.current).toBeLessThanOrEqual(vitals!.max);
      expect(vitals!.max).toBeLessThanOrEqual(SCENE_LIMITS.manualVitalsMax);
    }
    // HP-кольца адаптера записи: все showHp-токены, включая скрытого; на ТВ
    // остаются только видимые.
    const hpIds = model.tokens
      .filter((token) => token.presentation.hp !== undefined)
      .map((token) => token.id);
    expect(hpIds).toEqual(OCCLUSION_EXPECTED.gmHpRingTokenIds);
    expect(hpIds.slice(0, -1)).toEqual(OCCLUSION_EXPECTED.hpRingTokenIds);
  });

  it('инициатива: ход у «Ash scout» за стеной; скрытый наблюдатель есть в записи, но не на ТВ', () => {
    const initiative = parsed.initiative!;
    expect(initiative).toMatchObject({
      enabled: true,
      round: OCCLUSION_EXPECTED.round,
      turnTokenId: OCCLUSION_EXPECTED.turnTokenId,
    });
    // Ход — именно токен за стеной: его фокус на ТВ даёт ауру стене-экрану.
    expect(
      parsed.tokens.find((token) => token.id === initiative.turnTokenId)?.label,
    ).toBe(OCCLUSION_EXPECTED.turnTokenLabel);
    expect(initiative.entries).toHaveLength(parsed.tokens.length);
    const tokenIds = new Set(parsed.tokens.map((token) => token.id));
    for (const entry of initiative.entries) {
      expect(tokenIds.has(entry.tokenId), `строка ${entry.tokenId}`).toBe(true);
    }
    expect(
      initiative.entries.find(
        (entry) => entry.tokenId === OCCLUSION_EXPECTED.hiddenTokenId,
      )?.value,
    ).toBe(OCCLUSION_EXPECTED.hiddenInitiativeValue);
    expect(
      initiative.entries
        .filter((entry) => entry.tokenId !== OCCLUSION_EXPECTED.hiddenTokenId)
        .map((entry) => entry.tokenId),
    ).toEqual(OCCLUSION_EXPECTED.visibleInitiativeTokenIds);
  });

  it('ожидания совпадают с данными: подписи, стопка и призраки', () => {
    const visible = parsed.tokens.filter((token) => token.visible);
    expect(visible.map((token) => token.id)).toEqual(
      OCCLUSION_EXPECTED.visibleTokenIds,
    );
    expect(visible.map((token) => token.label)).toEqual(
      OCCLUSION_EXPECTED.visibleTokenLabels,
    );
    expect(
      visible
        .filter((token) => token.kind !== 'pc')
        .map((token) => token.label),
    ).toEqual(OCCLUSION_EXPECTED.stageCardLabels);
    // Призраки диорамы на ТВ ссылаются на реальные токены сцены: focused
    // «Ash scout» (ход) не призрак, призрак только у заднего токена стопки;
    // стек и коллизия подписей — одна и та же перекрывающаяся пара.
    expect(OCCLUSION_EXPECTED.dioramaGhosts).toEqual([
      { tokenId: TK.overlapBack, reason: 'token' },
    ]);
    expect(OCCLUSION_EXPECTED.dioramaGhostTokenIds).toEqual([TK.overlapBack]);
    // Текущий ход — токен за стеной; подпись хода совпадает с его меткой.
    expect(OCCLUSION_EXPECTED.turnTokenId).toBe(TK.behindWall);
    expect(OCCLUSION_EXPECTED.turnTokenLabel).toBe(
      visible.find((token) => token.id === TK.behindWall)?.label,
    );
    expect(OCCLUSION_EXPECTED.overlapStackFrontFirst).toEqual([
      TK.overlapFront,
      TK.overlapBack,
    ]);
    expect([...OCCLUSION_EXPECTED.collidingLabelTokenIds].sort()).toEqual(
      [...OCCLUSION_EXPECTED.overlapStackFrontFirst].sort(),
    );
  });
});
