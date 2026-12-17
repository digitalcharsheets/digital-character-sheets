import { describe, expect, it } from 'vitest';

import {
  BASELINE_SCENE_ID,
  makeSceneV5,
  makeSceneV6,
  readJsonFile,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectRejectedApply,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Валидация сцены v6: `path` (anchors/closed/width, без holes) и `groupId`
 * у примитивов; в v5 эти поля недопустимы. Ошибка — без записи и без `.bak`.
 */

const { workspace, args, seedScene } = setupSceneMigrationHarness();

describe('сцена v6: path и groupId', () => {
  const groupId = 'grp_0000000001';

  function pathPrimitive(
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      id: 'sp_0000000011',
      kind: 'path',
      role: 'decor',
      opacity: 1,
      points: [
        { x: 1, y: 1 },
        { x: 3, y: 2 },
        { x: 5, y: 1 },
      ],
      closed: false,
      ...overrides,
    };
  }

  it('v6 с невалидным path — ошибка «сцена v6 невалидна», файл не пишется', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [pathPrimitive({ points: [{ x: 1, y: 1 }] }), 'points вне диапазона'],
      [
        pathPrimitive({ closed: true, width: 0.4 }),
        'width недопустим у closed path',
      ],
      [pathPrimitive({ closed: 'yes' }), 'path.closed должен быть булевым'],
      [
        pathPrimitive({
          points: [
            { x: 1, y: 1 },
            { x: 30, y: 2 },
          ],
        }),
        'точка вне сетки',
      ],
      [pathPrimitive({ holes: [[{ x: 1, y: 1 }]] }), 'holes не поддерживаются'],
      [pathPrimitive({ width: 99 }), 'path.width вне диапазона'],
    ];
    for (const [primitive, expected] of cases) {
      const file = seedScene(
        { ...makeSceneV6(), primitives: [primitive] },
        BASELINE_SCENE_ID,
      );
      const before = snapshotTree(workspace.root);
      const applied = expectRejectedApply(
        args('--apply'),
        workspace.root,
        before,
      );
      expect(applied.json.errors[0].message).toContain('сцена v6 невалидна');
      expect(applied.json.errors[0].message).toContain(expected);
      expect(readJsonFile(file).v).toBe(6);
    }
  });

  it('v6 с битым groupId или groupId у токена — ошибка', () => {
    const badGroupPrimitive = {
      ...(makeSceneV6().primitives as Array<Record<string, unknown>>)[0],
      groupId: 'bad',
    };
    const badGroupToken = {
      ...(makeSceneV6().tokens as Array<Record<string, unknown>>)[0],
      groupId,
    };
    const cases: Array<[Record<string, unknown>, string]> = [
      [
        { ...makeSceneV6(), primitives: [badGroupPrimitive] },
        'groupId невалиден',
      ],
      [
        { ...makeSceneV6(), tokens: [badGroupToken] },
        'groupId допустим только у примитивов',
      ],
    ];
    for (const [scene, expected] of cases) {
      const file = seedScene(scene, BASELINE_SCENE_ID);
      const before = snapshotTree(workspace.root);
      const applied = expectRejectedApply(
        args('--apply'),
        workspace.root,
        before,
      );
      expect(applied.json.errors[0].message).toContain('сцена v6 невалидна');
      expect(applied.json.errors[0].message).toContain(expected);
      expect(readJsonFile(file).v).toBe(6);
    }
  });

  it('v5 с path/groupId — ошибка: поля schema v6 в v5 недопустимы', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [
        {
          ...makeSceneV5(),
          primitives: [
            {
              id: 'sp_0000000011',
              kind: 'path',
              role: 'decor',
              opacity: 1,
              points: [
                { x: 1, y: 1 },
                { x: 3, y: 2 },
              ],
              closed: false,
            },
          ],
        },
        'kind геометрии не поддерживается',
      ],
      [
        {
          ...makeSceneV5(),
          primitives: [
            {
              ...(
                makeSceneV5().primitives as Array<Record<string, unknown>>
              )[0],
              groupId,
            },
          ],
        },
        'groupId не поддерживается',
      ],
    ];
    for (const [scene, expected] of cases) {
      const file = seedScene(scene, BASELINE_SCENE_ID);
      const before = snapshotTree(workspace.root);
      const applied = expectRejectedApply(
        args('--apply'),
        workspace.root,
        before,
      );
      expect(applied.json.errors[0].message).toContain('сцена v5 невалидна');
      expect(applied.json.errors[0].message).toContain(expected);
      expect(readJsonFile(file).v).toBe(5);
    }
  });
});
