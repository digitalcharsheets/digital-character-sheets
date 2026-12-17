import { describe, expect, it } from 'vitest';

import {
  parseScenePatch,
  parseSceneValue,
  SCENE_LIMITS,
  scenePointCount,
  sceneWithinLimits,
  type ScenePrimitive,
  type SceneShapePrimitive,
} from '@/lib/scene';

import {
  ARENA_EXPECTED,
  ARENA_GRID,
  ARENA_KINDS,
  ARENA_PATCH,
  ARENA_RECORD,
  ARENA_ROLES,
  ARENA_SCENE_ID,
  ARENA_SCENE_NAME,
  ARENA_PRIMITIVE_IDS as ID,
  ARENA_TOKEN_IDS as TK,
} from '@tests/support/scene-arena';

/**
 * ─── LANDMARK: SUNKEN ARENA FIXTURE CONTRACT ──────────────────────────────
 * Фикстура — не только данные для скриншотов: серверный парсер и лимиты
 * должны принимать её без снисхождения. Тест фиксирует состав арены (роли,
 * типы, дырку, пунктир, токены, инициативу) и геометрию на сетке 0.5, чтобы
 * правка сценария не сломала visual-сценарий молча.
 */

type Polygon = Extract<SceneShapePrimitive, { kind: 'polygon' }>;
type Polyline = Extract<SceneShapePrimitive, { kind: 'polyline' }>;

const parsed = parseSceneValue(ARENA_RECORD, new Set(), true);
const shapes = parsed.primitives.filter(
  (primitive): primitive is SceneShapePrimitive => primitive.kind !== 'label',
);
const byId = (id: string): ScenePrimitive => {
  const found = parsed.primitives.find((primitive) => primitive.id === id);
  if (!found) throw new Error(`нет примитива ${id}`);
  return found;
};
const polyline = (id: string) => byId(id) as Polyline;
const role = (name: SceneShapePrimitive['role']) =>
  shapes.filter((shape) => shape.role === name);
const half = (value: number) => Number.isInteger(value * 2);

describe('фикстура «Sunken arena»: схема, лимиты и PATCH', () => {
  it('проходит строгий parseSceneValue и укладывается в лимиты', () => {
    expect(parsed).toMatchObject({
      v: 6,
      id: ARENA_SCENE_ID,
      name: ARENA_SCENE_NAME,
      background: 'stone-dark',
      visibleToPlayers: true,
    });
    expect(parsed.grid).toEqual({ cols: 24, rows: 24, unit: 'ft', size: 5 });
    expect(parsed.primitives).toHaveLength(21);
    expect(parsed.tokens).toHaveLength(9);
    expect(scenePointCount(parsed)).toBe(97);
    expect(sceneWithinLimits(parsed)).toBe(true);
    expect(scenePointCount(parsed)).toBeLessThanOrEqual(
      SCENE_LIMITS.totalPointsPerScene,
    );
    expect(parsed.primitives.length).toBeLessThanOrEqual(
      SCENE_LIMITS.primitivesPerScene,
    );
    expect(parsed.tokens.length).toBeLessThanOrEqual(
      SCENE_LIMITS.tokensPerScene,
    );
  });

  it('PATCH-тело сериализуется в ту же запись', () => {
    const body = JSON.parse(JSON.stringify(ARENA_PATCH)) as Record<
      string,
      unknown
    >;
    const patch = parseScenePatch(body, ARENA_GRID);
    expect(patch).toMatchObject({
      name: ARENA_SCENE_NAME,
      grid: ARENA_GRID,
      background: 'stone-dark',
      visibleToPlayers: true,
    });
    expect(patch.primitives).toEqual(parsed.primitives);
    expect(patch.tokens).toEqual(parsed.tokens);
    expect(patch.initiative).toEqual(parsed.initiative);
  });
});

describe('фикстура «Sunken arena»: роли, типы и стиль', () => {
  it('покрывает все шесть ролей и все пять типов примитивов', () => {
    expect([...new Set(shapes.map((shape) => shape.role))].sort()).toEqual(
      [...ARENA_ROLES].sort(),
    );
    expect(
      [...new Set(parsed.primitives.map((primitive) => primitive.kind))].sort(),
    ).toEqual([...ARENA_KINDS].sort());
    const count = (predicate: (primitive: ScenePrimitive) => boolean) =>
      parsed.primitives.filter(predicate).length;
    // Порядок ARENA_ROLES: floor, wall, door, water, hazard, decor.
    expect(
      ARENA_ROLES.map((name) =>
        count(
          (primitive) => primitive.kind !== 'label' && primitive.role === name,
        ),
      ),
    ).toEqual([2, 4, 4, 1, 2, 6]);
    // Порядок ARENA_KINDS: rect, ellipse, polygon, polyline, label.
    expect(ARENA_KINDS.map((kind) => count((p) => p.kind === kind))).toEqual([
      3, 5, 2, 9, 2,
    ]);
    // Роль есть только у фигур: label её не несёт.
    expect(
      parsed.primitives
        .filter((primitive) => primitive.kind === 'label')
        .every((primitive) => !('role' in primitive)),
    ).toBe(true);
  });

  it('вода с дыркой, стены с проёмами, двери, hazard и декор', () => {
    const moat = byId(ID.moat) as Polygon;
    expect(moat).toMatchObject({ role: 'water', opacity: 0.86 });
    expect(moat.points).toHaveLength(12);
    expect(moat.holes).toHaveLength(1);
    expect(moat.holes![0]).toHaveLength(12);
    // Дырка целиком внутри внешнего кольца: её точки ближе к центру арены.
    const distance = (point: { x: number; y: number }) =>
      Math.hypot(point.x - 12, point.y - 12);
    expect(Math.max(...moat.holes![0].map(distance))).toBeLessThan(
      Math.min(...moat.points.map(distance)),
    );

    expect(role('wall')).toHaveLength(4);
    for (const wall of role('wall')) {
      expect(wall).toMatchObject({
        kind: 'polyline',
        width: 0.45,
        opacity: 0.92,
      });
    }
    const doors = role('door');
    expect(doors).toHaveLength(4);
    for (const door of doors) {
      expect(door).toMatchObject({ kind: 'polyline', width: 0.3 });
    }
    expect(doors.every((door) => door.dash === undefined)).toBe(true);
    // Северный проём: начала NW/NE дуг и дверь между ними (3 клетки по y = 4).
    expect(polyline(ID.wallNorthWest).points[0]).toEqual({ x: 10.5, y: 4 });
    expect(polyline(ID.wallNorthEast).points[0]).toEqual({ x: 13.5, y: 4 });
    expect(polyline(ID.doorNorth).points).toEqual([
      { x: 10.5, y: 4 },
      { x: 13.5, y: 4 },
    ]);

    expect(byId(ID.hazardCursedGround)).toMatchObject({
      kind: 'polygon',
      role: 'hazard',
      dash: true,
      dashSpacing: 4,
      opacity: 0.8,
      label: 'Cursed ground',
    });
    expect(byId(ID.hazardFissure)).toMatchObject({
      kind: 'polyline',
      role: 'hazard',
      dash: true,
      dashSpacing: 2.5,
      width: 0.4,
    });

    const decor = role('decor');
    expect(decor.filter((shape) => shape.kind === 'ellipse')).toHaveLength(4);
    expect(decor.filter((shape) => shape.kind === 'rect')).toHaveLength(2);
    expect(
      decor.filter((shape) => shape.dash === true).map((shape) => shape.id),
    ).toEqual([ID.columnSouthEast]);
    expect(byId(ID.altar)).toMatchObject({ label: 'Altar', opacity: 0.95 });
    expect(byId(ID.columnSouthEast)).toMatchObject({
      kind: 'ellipse',
      rx: 1,
      ry: 1,
      dashSpacing: 3,
    });
  });

  it('метки, подписи зон и диапазоны opacity/width/dashSpacing', () => {
    const labels = parsed.primitives.filter(
      (primitive) => primitive.kind === 'label',
    );
    expect(
      labels.map((label) => (label.kind === 'label' ? label.text : '')),
    ).toEqual(['SUNKEN ARENA', 'The Sunken Moat']);
    const texts = new Set([
      ...labels.map((label) => (label.kind === 'label' ? label.text : '')),
      ...shapes.map((shape) => shape.label ?? ''),
    ]);
    for (const text of ARENA_EXPECTED.zoneTexts) {
      expect(texts.has(text), `метка «${text}» потерялась`).toBe(true);
    }

    for (const primitive of parsed.primitives) {
      expect(
        primitive.opacity >= SCENE_LIMITS.opacityMin &&
          primitive.opacity <= SCENE_LIMITS.opacityMax,
      ).toBe(true);
    }
    for (const shape of shapes) {
      if (shape.kind === 'polyline' && shape.width !== undefined) {
        expect(
          shape.width >= SCENE_LIMITS.strokeWidthMin &&
            shape.width <= SCENE_LIMITS.strokeWidthMax,
        ).toBe(true);
      }
      if (shape.dashSpacing !== undefined) {
        expect(
          shape.dashSpacing >= SCENE_LIMITS.dashSpacingMin &&
            shape.dashSpacing <= SCENE_LIMITS.dashSpacingMax,
        ).toBe(true);
      }
    }
    // В фикстуре есть и полупрозрачные слои, и полностью непрозрачные.
    expect(shapes.some((shape) => shape.opacity < 1)).toBe(true);
    expect(shapes.some((shape) => shape.opacity === 0.95)).toBe(true);
  });
});

describe('фикстура «Sunken arena»: токены и инициатива', () => {
  it('PC, NPC, враги 1/2/3, скрытый враг, showHp:false и manualVitals', () => {
    const tokens = parsed.tokens;
    expect(tokens.filter((token) => token.kind === 'pc')).toHaveLength(1);
    expect(tokens.filter((token) => token.kind === 'npc')).toHaveLength(1);
    const enemies = tokens.filter((token) => token.kind === 'enemy');
    expect(enemies).toHaveLength(7);
    const size = (value: 1 | 2 | 3) =>
      enemies.filter((token) => token.size === value);
    // Три видимых одинарных + скрытый шаман, две двойки и одна тройка.
    expect([size(1).length, size(2).length, size(3).length]).toEqual([4, 2, 1]);
    expect(size(1).length).toBeGreaterThanOrEqual(3);
    expect(size(2).length).toBeGreaterThanOrEqual(2);
    expect(size(3).length).toBeGreaterThanOrEqual(1);
    expect(size(1).filter((token) => token.visible)).toHaveLength(3);

    const hidden = tokens.filter((token) => !token.visible);
    expect(hidden).toHaveLength(1);
    expect(hidden[0]).toMatchObject({
      id: ARENA_EXPECTED.hiddenTokenId,
      kind: 'enemy',
      label: ARENA_EXPECTED.hiddenTokenLabel,
      size: 1,
      showHp: true,
    });
    expect(TK.hiddenShaman).toBe(ARENA_EXPECTED.hiddenTokenId);

    // Ровно один токен без HP; ручные виталии у него есть, но их скрывает
    // showHp:false — это проверяет visual-сценарий на ТВ и в редакторе.
    const noHp = tokens.filter((token) => !token.showHp);
    expect(noHp).toHaveLength(1);
    expect(noHp[0]).toMatchObject({
      id: ARENA_EXPECTED.noHpTokenId,
      kind: 'enemy',
      size: 2,
      visible: true,
      manualVitals: { current: 22, max: 30 },
    });
    expect(tokens.every((token) => token.manualVitals !== undefined)).toBe(
      true,
    );
    for (const token of tokens) {
      const vitals = token.manualVitals!;
      expect(Number.isInteger(vitals.current)).toBe(true);
      expect(Number.isInteger(vitals.max)).toBe(true);
      expect(vitals.max).toBeGreaterThanOrEqual(1);
      expect(vitals.current).toBeGreaterThanOrEqual(0);
      expect(vitals.current).toBeLessThanOrEqual(vitals.max);
      expect(vitals.max).toBeLessThanOrEqual(SCENE_LIMITS.manualVitalsMax);
    }
    expect(
      tokens.filter((token) => token.showHp && token.manualVitals).length,
    ).toBe(8);
  });

  it('инициатива: ход у PC; скрытый шаман есть в записи, но не в видимом списке', () => {
    const initiative = parsed.initiative!;
    expect(initiative).toMatchObject({
      enabled: true,
      round: 3,
      turnTokenId: ARENA_EXPECTED.turnTokenId,
    });
    expect(initiative.entries).toHaveLength(parsed.tokens.length);
    const tokenIds = new Set(parsed.tokens.map((token) => token.id));
    for (const entry of initiative.entries) {
      expect(tokenIds.has(entry.tokenId), `строка ${entry.tokenId}`).toBe(true);
      expect(Number.isInteger(entry.value)).toBe(true);
      expect(entry.value).toBeGreaterThanOrEqual(-999);
      expect(entry.value).toBeLessThanOrEqual(999);
    }
    expect(
      initiative.entries.find(
        (entry) => entry.tokenId === ARENA_EXPECTED.hiddenTokenId,
      )?.value,
    ).toBe(ARENA_EXPECTED.hiddenInitiativeValue);
    // Видимый список ТВ — те же строки без скрытого шамана, по убыванию.
    expect(
      initiative.entries
        .filter((entry) => entry.tokenId !== ARENA_EXPECTED.hiddenTokenId)
        .map((entry) => entry.tokenId),
    ).toEqual(ARENA_EXPECTED.visibleInitiativeTokenIds);
  });
});

describe('фикстура «Sunken arena»: геометрия на сетке 0.5', () => {
  it('все координаты примитивов и токенов кратны 0.5 и лежат в сетке', () => {
    const checkPoint = (point: { x: number; y: number }, what: string) => {
      expect(half(point.x), `${what}.x = ${point.x}`).toBe(true);
      expect(half(point.y), `${what}.y = ${point.y}`).toBe(true);
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(ARENA_GRID.cols);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeLessThanOrEqual(ARENA_GRID.rows);
    };
    for (const primitive of parsed.primitives) {
      if (primitive.kind === 'label') {
        checkPoint(primitive, primitive.id);
        continue;
      }
      if (primitive.kind === 'rect') {
        for (const field of ['x', 'y', 'w', 'h'] as const) {
          expect(half(primitive[field]), `${primitive.id}.${field}`).toBe(true);
        }
        expect(primitive.x + primitive.w).toBeLessThanOrEqual(ARENA_GRID.cols);
        expect(primitive.y + primitive.h).toBeLessThanOrEqual(ARENA_GRID.rows);
        expect(primitive.w).toBeGreaterThanOrEqual(0.5);
        expect(primitive.h).toBeGreaterThanOrEqual(0.5);
        continue;
      }
      if (primitive.kind === 'ellipse') {
        // Углы габаритной рамки — на сетке 0.5; четвертные rx/ry допустимы.
        for (const corner of [
          primitive.cx - primitive.rx,
          primitive.cx + primitive.rx,
          primitive.cy - primitive.ry,
          primitive.cy + primitive.ry,
        ]) {
          expect(half(corner), `${primitive.id}: угол ${corner}`).toBe(true);
        }
        expect(primitive.cx - primitive.rx).toBeGreaterThanOrEqual(0);
        expect(primitive.cx + primitive.rx).toBeLessThanOrEqual(
          ARENA_GRID.cols,
        );
        expect(primitive.cy - primitive.ry).toBeGreaterThanOrEqual(0);
        expect(primitive.cy + primitive.ry).toBeLessThanOrEqual(
          ARENA_GRID.rows,
        );
        continue;
      }
      primitive.points.forEach((point, index) =>
        checkPoint(point, `${primitive.id}.points[${index}]`),
      );
      if (primitive.kind === 'polygon' && primitive.holes) {
        primitive.holes.forEach((ring, holeIndex) =>
          ring.forEach((point, index) =>
            checkPoint(point, `${primitive.id}.holes[${holeIndex}][${index}]`),
          ),
        );
      }
    }
    for (const token of parsed.tokens) {
      const what = `token ${token.id}`;
      expect(half(token.x), `${what}.x = ${token.x}`).toBe(true);
      expect(half(token.y), `${what}.y = ${token.y}`).toBe(true);
      expect(token.x).toBeGreaterThanOrEqual(0);
      expect(token.y).toBeGreaterThanOrEqual(0);
      expect(token.x).toBeLessThanOrEqual(ARENA_GRID.cols - token.size);
      expect(token.y).toBeLessThanOrEqual(ARENA_GRID.rows - token.size);
    }

    // id детерминированы, уникальны и в формате Crockford (10 символов).
    const idPattern = /^(?:sc|sp|tk)_[0-9A-HJKMNP-TV-Z]{10}$/;
    const ids = [
      ARENA_SCENE_ID,
      ...parsed.primitives.map((primitive) => primitive.id),
      ...parsed.tokens.map((token) => token.id),
    ];
    expect(ids.filter((id) => !idPattern.test(id))).toEqual([]);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
