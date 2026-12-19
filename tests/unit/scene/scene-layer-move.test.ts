import { describe, expect, it } from 'vitest';

import {
  buildLayerBlocks,
  buildLayerFocusRows,
  canMoveLayerRow,
  groupLayerKey,
  moveLayers,
  movePrimitiveLayers,
  moveTokenLayers,
  primitiveLayerKey,
  tokenLayerKey,
} from '@/components/scene/scene-layer-model';
import type { ScenePrimitive, SceneRecord } from '@/lib/scene';

import {
  G5_GROUPED_FLOOR,
  G5_IDS,
  g5LayersScene,
} from '@tests/support/scene-g5-fixtures';

/**
 * Панель слоёв (G5.1), перемещение: блоки групп, ±1/в начало/в конец и
 * края списка. Элемент перескакивает соседний блок целиком; группа двигается
 * как один блок, внутренний порядок участников сохраняется; без групп ±1
 * совпадает с `reorderPrimitives`/`reorderToken`.
 */

const ids = (scene: SceneRecord): string[] =>
  scene.primitives.map((primitive) => primitive.id);

const order = (scene: SceneRecord): string[] =>
  buildLayerBlocks(scene).map((block) => block.key);

function withGroup(primitives: ScenePrimitive[]): SceneRecord {
  return g5LayersScene({ primitives });
}

describe('movePrimitiveLayers: блоки и группы', () => {
  it('без групп ±1 совпадает с reorderPrimitives, края — no-op', () => {
    const scene = withGroup(
      g5LayersScene().primitives.map((primitive) => {
        if (!('groupId' in primitive)) return primitive;
        const { groupId: _dropped, ...rest } = primitive;
        return rest as ScenePrimitive;
      }),
    );
    expect(
      ids(movePrimitiveLayers(scene, [G5_IDS.northWall], 'forward')),
    ).toEqual([
      G5_IDS.floor,
      G5_IDS.southWall,
      G5_IDS.northWall,
      G5_IDS.ellipse,
      G5_IDS.label,
    ]);
    expect(
      ids(movePrimitiveLayers(scene, [G5_IDS.northWall], 'backward')),
    ).toEqual([
      G5_IDS.northWall,
      G5_IDS.floor,
      G5_IDS.southWall,
      G5_IDS.ellipse,
      G5_IDS.label,
    ]);
    expect(movePrimitiveLayers(scene, [G5_IDS.label], 'forward')).toBe(scene);
    expect(movePrimitiveLayers(scene, [G5_IDS.floor], 'backward')).toBe(scene);
    expect(movePrimitiveLayers(scene, ['sp_MISSING00'], 'forward')).toBe(scene);
  });

  it('элемент под группой перескакивает весь блок группы за один шаг', () => {
    const scene = g5LayersScene();
    const moved = movePrimitiveLayers(scene, [G5_IDS.floor], 'forward');
    expect(ids(moved)).toEqual([
      G5_IDS.northWall,
      G5_IDS.southWall,
      G5_IDS.floor,
      G5_IDS.ellipse,
      G5_IDS.label,
    ]);
    expect(order(moved)).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      primitiveLayerKey(G5_IDS.floor),
      groupLayerKey(G5_IDS.group),
    ]);
  });

  it('группа двигается как блок, внутренний порядок сохраняется', () => {
    const scene = g5LayersScene();
    const forward = movePrimitiveLayers(scene, [G5_IDS.northWall], 'forward');
    expect(ids(forward)).toEqual([
      G5_IDS.floor,
      G5_IDS.ellipse,
      G5_IDS.northWall,
      G5_IDS.southWall,
      G5_IDS.label,
    ]);
    expect(order(forward)).toEqual([
      primitiveLayerKey(G5_IDS.label),
      groupLayerKey(G5_IDS.group),
      primitiveLayerKey(G5_IDS.ellipse),
      primitiveLayerKey(G5_IDS.floor),
    ]);
    const backward = movePrimitiveLayers(
      scene,
      [G5_IDS.northWall, G5_IDS.southWall],
      'backward',
    );
    expect(order(backward)).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      primitiveLayerKey(G5_IDS.floor),
      groupLayerKey(G5_IDS.group),
    ]);
    expect(ids(backward)).toEqual([
      G5_IDS.northWall,
      G5_IDS.southWall,
      G5_IDS.floor,
      G5_IDS.ellipse,
      G5_IDS.label,
    ]);
  });

  it('в начало/в конец переносит выбранные блоки, не трогая остальные', () => {
    const scene = g5LayersScene();
    const front = movePrimitiveLayers(scene, [G5_IDS.floor], 'front');
    expect(order(front)).toEqual([
      primitiveLayerKey(G5_IDS.floor),
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      groupLayerKey(G5_IDS.group),
    ]);
    expect(ids(front)).toEqual([
      G5_IDS.northWall,
      G5_IDS.southWall,
      G5_IDS.ellipse,
      G5_IDS.label,
      G5_IDS.floor,
    ]);
    const back = movePrimitiveLayers(
      scene,
      [G5_IDS.label, G5_IDS.ellipse],
      'back',
    );
    expect(order(back)).toEqual([
      groupLayerKey(G5_IDS.group),
      primitiveLayerKey(G5_IDS.floor),
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
    ]);
    expect(
      order(
        movePrimitiveLayers(scene, [G5_IDS.label, G5_IDS.ellipse], 'front'),
      ),
    ).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      groupLayerKey(G5_IDS.group),
      primitiveLayerKey(G5_IDS.floor),
    ]);
  });

  it('несмежная группа при перемещении становится непрерывной', () => {
    const scene = withGroup([
      ...G5_GROUPED_FLOOR,
      {
        id: G5_IDS.ellipse,
        kind: 'ellipse',
        role: 'decor',
        opacity: 1,
        cx: 6,
        cy: 4,
        rx: 1,
        ry: 1,
        groupId: G5_IDS.group,
      },
    ]);
    const moved = movePrimitiveLayers(scene, [G5_IDS.northWall], 'backward');
    expect(ids(moved)).toEqual([
      G5_IDS.northWall,
      G5_IDS.ellipse,
      G5_IDS.floor,
    ]);
    expect(order(moved)).toEqual([
      primitiveLayerKey(G5_IDS.floor),
      groupLayerKey(G5_IDS.group),
    ]);
  });
});

describe('moveTokenLayers и moveLayers', () => {
  it('одиночный токен ±1 идёт через reorderToken, край — no-op', () => {
    const scene = g5LayersScene();
    expect(
      moveTokenLayers(scene, [G5_IDS.pcToken], 'forward').tokens.map(
        (token) => token.id,
      ),
    ).toEqual([G5_IDS.enemyToken, G5_IDS.pcToken, G5_IDS.hiddenToken]);
    expect(moveTokenLayers(scene, [G5_IDS.hiddenToken], 'forward')).toBe(scene);
    expect(moveTokenLayers(scene, [G5_IDS.pcToken], 'backward')).toBe(scene);
  });

  it('несколько токенов двигаются блоками и в начало/конец', () => {
    const scene = g5LayersScene();
    expect(
      moveTokenLayers(
        scene,
        [G5_IDS.pcToken, G5_IDS.hiddenToken],
        'forward',
      ).tokens.map((token) => token.id),
    ).toEqual([G5_IDS.enemyToken, G5_IDS.pcToken, G5_IDS.hiddenToken]);
    expect(
      moveTokenLayers(scene, [G5_IDS.enemyToken], 'front').tokens.map(
        (token) => token.id,
      ),
    ).toEqual([G5_IDS.pcToken, G5_IDS.hiddenToken, G5_IDS.enemyToken]);
    expect(
      moveTokenLayers(scene, [G5_IDS.hiddenToken], 'back').tokens.map(
        (token) => token.id,
      ),
    ).toEqual([G5_IDS.hiddenToken, G5_IDS.pcToken, G5_IDS.enemyToken]);
  });

  it('moveLayers двигает примитивы и токены вместе; без изменений — тот же объект', () => {
    const scene = g5LayersScene();
    const moved = moveLayers(
      scene,
      { primitiveIds: [G5_IDS.floor], tokenIds: [G5_IDS.pcToken] },
      'forward',
    );
    expect(ids(moved)).toEqual([
      G5_IDS.northWall,
      G5_IDS.southWall,
      G5_IDS.floor,
      G5_IDS.ellipse,
      G5_IDS.label,
    ]);
    expect(moved.tokens.map((token) => token.id)).toEqual([
      G5_IDS.enemyToken,
      G5_IDS.pcToken,
      G5_IDS.hiddenToken,
    ]);
    expect(
      moveLayers(
        scene,
        { primitiveIds: [G5_IDS.label], tokenIds: [G5_IDS.hiddenToken] },
        'forward',
      ),
    ).toBe(scene);
    expect(moveLayers(scene, { primitiveIds: [], tokenIds: [] }, 'front')).toBe(
      scene,
    );
  });
});

describe('canMoveLayerRow: края списка', () => {
  function rowFor(scene: SceneRecord, key: string) {
    return buildLayerFocusRows(scene, buildLayerBlocks(scene), new Set()).find(
      (row) => row.key === key,
    )!;
  }

  it('верхняя строка не идёт вперёд, нижняя — назад; токены отдельно', () => {
    const scene = g5LayersScene();
    const blocks = buildLayerBlocks(scene);
    const top = rowFor(scene, primitiveLayerKey(G5_IDS.label));
    expect(canMoveLayerRow(scene, blocks, top, 'forward')).toBe(false);
    expect(canMoveLayerRow(scene, blocks, top, 'front')).toBe(false);
    expect(canMoveLayerRow(scene, blocks, top, 'backward')).toBe(true);
    expect(canMoveLayerRow(scene, blocks, top, 'back')).toBe(true);

    const bottom = rowFor(scene, primitiveLayerKey(G5_IDS.floor));
    expect(canMoveLayerRow(scene, blocks, bottom, 'backward')).toBe(false);
    expect(canMoveLayerRow(scene, blocks, bottom, 'back')).toBe(false);
    expect(canMoveLayerRow(scene, blocks, bottom, 'forward')).toBe(true);

    const group = rowFor(scene, groupLayerKey(G5_IDS.group));
    expect(canMoveLayerRow(scene, blocks, group, 'forward')).toBe(true);
    expect(canMoveLayerRow(scene, blocks, group, 'backward')).toBe(true);

    expect(
      canMoveLayerRow(
        scene,
        blocks,
        rowFor(scene, tokenLayerKey(G5_IDS.hiddenToken)),
        'forward',
      ),
    ).toBe(false);
    expect(
      canMoveLayerRow(
        scene,
        blocks,
        rowFor(scene, tokenLayerKey(G5_IDS.pcToken)),
        'backward',
      ),
    ).toBe(false);
  });
});
