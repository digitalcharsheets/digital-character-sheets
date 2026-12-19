import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  parseSceneValue,
  upgradeSceneV5,
} from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  makeSceneV5,
  readJsonFile,
} from '@tests/support/data-upgrade-fixtures';
import {
  applyAndGetSceneChange,
  expectSceneMigrationDryRun,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Характеризация известного ограничения замороженного конвертера v5 → v6:
 * `isSnappedCoordinate`/`isExtent` проверяют
 * `Number.isInteger(Math.round(value * 2))`, что для конечного числа всегда
 * истинно. Поэтому дробные координаты (0.26/0.24/0.74) считаются «на сетке»
 * и переносятся в v9 как есть, без округления. Runtime читает такие файлы
 * мягко (`lenientGeometry`), а строгая запись новые off-grid значения
 * отвергает. Конвертер не меняем: тест фиксирует фактическое поведение.
 */

const harness = setupSceneMigrationHarness();
const { args, seedScene, workspace } = harness;

const OFF_GRID = {
  polygon: [
    { x: 0.26, y: 0.24 },
    { x: 6.74, y: 0.24 },
    { x: 6.74, y: 4.74 },
    { x: 0.26, y: 4.74 },
  ],
  hole: [
    { x: 2.24, y: 1.26 },
    { x: 4.74, y: 1.26 },
    { x: 4.74, y: 3.24 },
    { x: 2.24, y: 3.24 },
  ],
  polyline: [
    { x: 0.24, y: 6.26 },
    { x: 5.74, y: 6.74 },
  ],
  rect: { x: 0.74, y: 8.26, w: 2.24, h: 1.74 },
  label: { x: 10.26, y: 10.74 },
};

function fractionalScene(): Record<string, unknown> {
  return makeSceneV5({
    primitives: [
      {
        id: 'sp_0000000011',
        kind: 'polygon',
        role: 'floor',
        opacity: 1,
        points: OFF_GRID.polygon,
        holes: [OFF_GRID.hole],
      },
      {
        id: 'sp_0000000012',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: OFF_GRID.polyline,
        width: 0.24,
      },
      {
        id: 'sp_0000000013',
        kind: 'rect',
        role: 'water',
        opacity: 1,
        ...OFF_GRID.rect,
      },
      {
        id: 'sp_0000000014',
        kind: 'label',
        x: OFF_GRID.label.x,
        y: OFF_GRID.label.y,
        text: 'Метка',
        opacity: 1,
      },
    ],
  });
}

describe('сцена v5 с дробными координатами: характеризация', () => {
  it('runtime читает v5 мягко и сохраняет off-grid значения без округления', () => {
    const scene = fractionalScene();
    const record = upgradeSceneV5(scene);
    expect(record).not.toBeNull();
    expect(record!.v).toBe(10);
    expect(record!.texture).toBe('off');
    expect(record!.primitives[0]).toMatchObject({
      kind: 'polygon',
      points: OFF_GRID.polygon,
      holes: [OFF_GRID.hole],
    });
    expect(record!.primitives[2]).toMatchObject({
      kind: 'rect',
      ...OFF_GRID.rect,
    });

    const lazy = normalizeSceneRecord(scene);
    expect(lazy).not.toBeNull();
    expect(lazy!.primitives[0]).toMatchObject({
      kind: 'polygon',
      points: OFF_GRID.polygon,
    });
    expect(lazy!.primitives[3]).toMatchObject({
      kind: 'label',
      ...OFF_GRID.label,
    });
  });

  it('data:upgrade принимает дроби и переносит их в v9 как есть', () => {
    const original = fractionalScene();
    const file = seedScene(original, BASELINE_SCENE_ID);

    const dry = expectSceneMigrationDryRun(
      args('--dry-run'),
      workspace.root,
      BASELINE_SCENE_ID,
      5,
    );
    expect(dry.json.errors).toEqual([]);

    const { change } = applyAndGetSceneChange(
      args('--apply'),
      BASELINE_SCENE_ID,
    );
    expect(change).toMatchObject({ applied: true });

    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(10);
    expect(stored.texture).toBe('off');
    expect(stored.rev).toBe((original.rev as number) + 1);
    // Конвертер не округляет: значения 0.26/0.24/0.74 остались точными.
    expect(stored.primitives).toEqual(original.primitives);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);

    // Runtime читает мигрированный v9 мягко, а strict-запись новые off-grid
    // значения по-прежнему отвергает: известное ограничение конвертера.
    expect(normalizeSceneRecord(stored)).not.toBeNull();
    expect(() => parseSceneValue(stored, null, false)).toThrow(/snapped/);
  });

  it('контроль: те же значения на сетке 0.5 проходят strict-разбор', () => {
    const onGrid = makeSceneV5({
      primitives: [
        {
          id: 'sp_0000000011',
          kind: 'polygon',
          role: 'floor',
          opacity: 1,
          points: [
            { x: 0.5, y: 0.5 },
            { x: 6.5, y: 0.5 },
            { x: 6.5, y: 4.5 },
          ],
        },
      ],
    });
    const migrated = upgradeSceneV5(onGrid);
    expect(migrated).not.toBeNull();
    expect(() => parseSceneValue(migrated, null, false)).not.toThrow();
  });
});
