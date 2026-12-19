import { describe, expect, it } from 'vitest';

import {
  buildLayerBlocks,
  buildLayerFocusRows,
  groupLayerKey,
  primitiveLayerKey,
  rangeLayerSelection,
  selectedLayerBlockKeys,
  tokenLayerKey,
} from '@/components/scene/scene-layer-model';
import type { ScenePrimitive, SceneRecord } from '@/lib/scene';

import {
  G5_GROUPED_FLOOR,
  G5_IDS,
  g5LayersScene,
} from '@tests/support/scene-g5-fixtures';

/**
 * Панель слоёв (G5.1), чистая часть: блоки групп, диапазоны и перемещение.
 * Z-порядок — массив `primitives` снизу вверх; панель показывает блоки сверху
 * вниз. Группа — один блок: элемент перескакивает соседний блок целиком,
 * внутренний порядок участников сохраняется, а несмежные участники при
 * перемещении собираются рядом (операция панели, не модели).
 */

function withGroup(primitives: ScenePrimitive[]): SceneRecord {
  return g5LayersScene({ primitives });
}

describe('buildLayerBlocks: блоки сверху вниз', () => {
  it('ставит группу на место верхнего участника, участники — сверху вниз', () => {
    const scene = g5LayersScene();
    const blocks = buildLayerBlocks(scene);
    expect(blocks.map((block) => block.key)).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      groupLayerKey(G5_IDS.group),
      primitiveLayerKey(G5_IDS.floor),
    ]);
    const group = blocks[2];
    expect(group.kind).toBe('group');
    if (group.kind !== 'group') return;
    expect(group.members.map((member) => member.id)).toEqual([
      G5_IDS.southWall,
      G5_IDS.northWall,
    ]);
    // Внутренний порядок для переноса — снизу вверх, как в массиве.
    expect(group.ids).toEqual([G5_IDS.northWall, G5_IDS.southWall]);
    expect(group.topIndex).toBe(2);
  });

  it('одиночный groupId (остаток) показывается обычной строкой', () => {
    const scene = withGroup([
      {
        id: G5_IDS.floor,
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 4,
        h: 4,
        groupId: G5_IDS.group,
      },
      {
        id: G5_IDS.label,
        kind: 'label',
        x: 2,
        y: 2,
        text: 'Solo',
        opacity: 1,
      },
    ]);
    const blocks = buildLayerBlocks(scene);
    expect(blocks.map((block) => block.kind)).toEqual([
      'primitive',
      'primitive',
    ]);
    expect(blocks.map((block) => block.key)).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.floor),
    ]);
  });

  it('несмежная группа собирается в один блок на месте верхнего участника', () => {
    const scene = withGroup([
      ...G5_GROUPED_FLOOR,
      {
        id: G5_IDS.southWall,
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 1,
        y: 8,
        w: 10,
        h: 0.5,
        groupId: G5_IDS.group,
      },
    ]);
    const blocks = buildLayerBlocks(scene);
    expect(blocks.map((block) => block.key)).toEqual([
      groupLayerKey(G5_IDS.group),
      primitiveLayerKey(G5_IDS.floor),
    ]);
  });
});

describe('buildLayerFocusRows и диапазоны', () => {
  it('свёрнутая группа даёт только заголовок, раскрытая — участников', () => {
    const scene = g5LayersScene();
    const blocks = buildLayerBlocks(scene);
    const expanded = buildLayerFocusRows(scene, blocks, new Set());
    expect(expanded.map((row) => row.key)).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      groupLayerKey(G5_IDS.group),
      primitiveLayerKey(G5_IDS.southWall),
      primitiveLayerKey(G5_IDS.northWall),
      primitiveLayerKey(G5_IDS.floor),
      tokenLayerKey(G5_IDS.hiddenToken),
      tokenLayerKey(G5_IDS.enemyToken),
      tokenLayerKey(G5_IDS.pcToken),
    ]);
    const collapsed = buildLayerFocusRows(
      scene,
      blocks,
      new Set([G5_IDS.group]),
    );
    expect(collapsed.map((row) => row.key)).toEqual([
      primitiveLayerKey(G5_IDS.label),
      primitiveLayerKey(G5_IDS.ellipse),
      groupLayerKey(G5_IDS.group),
      primitiveLayerKey(G5_IDS.floor),
      tokenLayerKey(G5_IDS.hiddenToken),
      tokenLayerKey(G5_IDS.enemyToken),
      tokenLayerKey(G5_IDS.pcToken),
    ]);
  });

  it('диапазон включает группу целиком и токены, не задевая соседей', () => {
    const scene = g5LayersScene();
    const rows = buildLayerFocusRows(scene, buildLayerBlocks(scene), new Set());
    const range = rangeLayerSelection(
      rows,
      primitiveLayerKey(G5_IDS.ellipse),
      tokenLayerKey(G5_IDS.pcToken),
    );
    expect(range).toEqual({
      primitiveIds: [
        G5_IDS.ellipse,
        G5_IDS.northWall,
        G5_IDS.southWall,
        G5_IDS.floor,
      ],
      tokenIds: [G5_IDS.hiddenToken, G5_IDS.enemyToken, G5_IDS.pcToken],
    });
    // Свёрнутая группа в диапазоне — тоже все участники.
    const collapsed = buildLayerFocusRows(
      scene,
      buildLayerBlocks(scene),
      new Set([G5_IDS.group]),
    );
    const collapsedRange = rangeLayerSelection(
      collapsed,
      primitiveLayerKey(G5_IDS.ellipse),
      primitiveLayerKey(G5_IDS.floor),
    );
    expect(collapsedRange).toEqual({
      primitiveIds: [
        G5_IDS.ellipse,
        G5_IDS.northWall,
        G5_IDS.southWall,
        G5_IDS.floor,
      ],
      tokenIds: [],
    });
    expect(
      rangeLayerSelection(rows, 'missing', primitiveLayerKey(G5_IDS.floor)),
    ).toBeNull();
    // Диапазон в обратную сторону (снизу вверх) симметричен.
    expect(
      rangeLayerSelection(
        rows,
        primitiveLayerKey(G5_IDS.ellipse),
        primitiveLayerKey(G5_IDS.ellipse),
      ),
    ).toEqual({ primitiveIds: [G5_IDS.ellipse], tokenIds: [] });
  });

  it('selectedLayerBlockKeys отмечает блок группы по любому участнику', () => {
    const scene = g5LayersScene();
    const blocks = buildLayerBlocks(scene);
    expect(
      selectedLayerBlockKeys(blocks, [G5_IDS.northWall]).has(
        groupLayerKey(G5_IDS.group),
      ),
    ).toBe(true);
    expect(
      selectedLayerBlockKeys(blocks, [G5_IDS.floor]).has(
        groupLayerKey(G5_IDS.group),
      ),
    ).toBe(false);
  });
});
