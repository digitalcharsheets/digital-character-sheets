import { describe, expect, it } from 'vitest';

import {
  addPrimitive,
  addToken,
  duplicateTokens,
  linkTokenToSheet,
  makePath,
  makePolygon,
  makePolyline,
  makeToken,
  updatePolylineWidth,
  updateShapeDash,
  updateShapeDashSpacing,
  type SceneArcPrimitive,
  type ScenePathPrimitive,
} from '@/lib/scene';

import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

describe('пунктир и дубликаты токенов', () => {
  it('включает пунктир и интервал у линий и полигонов', () => {
    const line = makePolyline(
      [
        { x: 1, y: 1 },
        { x: 5, y: 1 },
      ],
      'wall',
    );
    const source = addPrimitive(scene(), line);
    const dashed = updateShapeDash(source, line.id, true);
    expect(dashed.primitives[0]).toMatchObject({ dash: true });
    const solid = updateShapeDash(dashed, line.id, false);
    expect((solid.primitives[0] as { dash?: boolean }).dash).toBeUndefined();

    const polygon = makePolygon(
      [
        { x: 1, y: 1 },
        { x: 4, y: 1 },
        { x: 4, y: 4 },
      ],
      'wall',
    );
    const withPolygon = addPrimitive(scene(), polygon);
    const dashedPolygon = updateShapeDash(withPolygon, polygon.id, true);
    expect(dashedPolygon.primitives[0]).toMatchObject({ dash: true });
    const spaced = updateShapeDashSpacing(dashedPolygon, polygon.id, 99);
    expect(spaced.primitives[0]).toMatchObject({ dashSpacing: 10 });
    expect(
      updateShapeDashSpacing(spaced, polygon.id, 0.1).primitives[0],
    ).toMatchObject({ dashSpacing: 1 });
  });

  it('толщина v11: любой path и любая arc, открытая и замкнутая', () => {
    // Замкнутая кривая v7 тоже может нести толщину: замкнутая стена/дверь
    // рисуется обводкой, а заливка её игнорирует.
    const closedPath: ScenePathPrimitive = makePath(
      GRID,
      [
        { x: 2, y: 2 },
        { x: 8, y: 2 },
        { x: 8, y: 8 },
        { x: 2, y: 8 },
      ],
      { role: 'wall', closed: true },
    );
    const withPath = addPrimitive(scene(), closedPath);
    const thickPath = updatePolylineWidth(withPath, closedPath.id, 0.37);
    expect(thickPath.primitives[0]).toMatchObject({ width: 0.35 });

    const base: SceneArcPrimitive = {
      id: 'sp_0000000001',
      kind: 'arc',
      role: 'wall',
      opacity: 1,
      cx: 8,
      cy: 8,
      rx: 4,
      ry: 4,
      start: 0,
      end: 180,
      closed: false,
    };
    const withArc = addPrimitive(scene(), base);
    expect(
      updatePolylineWidth(withArc, base.id, 99).primitives[0],
    ).toMatchObject({ width: 2 });
    // С v11 толщина допустима и у замкнутой дуги — операция её ставит.
    const closedArc = addPrimitive(scene(), { ...base, closed: true });
    expect(
      updatePolylineWidth(closedArc, base.id, 1).primitives[0],
    ).toMatchObject({ closed: true, width: 1 });
  });

  it('дублирует токен игрока со сдвигом и новым id', () => {
    const token = makeToken(
      GRID,
      { x: 4, y: 4 },
      {
        label: 'Чума Воин',
        kind: 'pc',
      },
    );
    const source = addToken(scene(), token);
    const duplicated = duplicateTokens(source, [token.id]);
    expect(duplicated.scene.tokens).toHaveLength(2);
    expect(duplicated.ids[0]).not.toBe(token.id);
    expect(duplicated.scene.tokens[1]).toMatchObject({
      id: duplicated.ids[0],
      kind: 'pc',
      label: 'Чума Воин',
      x: 4.5,
      y: 4.5,
    });
  });
});

describe('привязка токена к листу', () => {
  it('врагу и NPC пишет только characterId, PC — ещё и memberId', () => {
    const enemy = makeToken(GRID, { x: 4, y: 4 }, { label: 'Враг' });
    const withEnemy = addToken(scene(), enemy);
    const linked = linkTokenToSheet(withEnemy, enemy.id, {
      kind: 'enemy',
      memberId: 'm_abcdefghijklmnop',
      characterId: 'ch_enemy123',
      characterName: 'Митраторг',
    });
    expect(linked.tokens[0]).toMatchObject({
      characterId: 'ch_enemy123',
      label: 'Митраторг',
    });
    expect(linked.tokens[0]).not.toHaveProperty('memberId');

    const pc = makeToken(GRID, { x: 4, y: 4 }, { label: 'Игрок', kind: 'pc' });
    const withPc = addToken(scene(), pc);
    const linkedPc = linkTokenToSheet(withPc, pc.id, {
      kind: 'pc',
      memberId: 'm_abcdefghijklmnop',
      characterId: 'ch_pc123',
    });
    expect(linkedPc.tokens[0]).toMatchObject({
      memberId: 'm_abcdefghijklmnop',
      characterId: 'ch_pc123',
    });

    const unlinked = linkTokenToSheet(linkedPc, pc.id, {
      kind: 'pc',
    });
    expect(unlinked.tokens[0]).not.toHaveProperty('memberId');
    expect(unlinked.tokens[0]).not.toHaveProperty('characterId');
  });
});
