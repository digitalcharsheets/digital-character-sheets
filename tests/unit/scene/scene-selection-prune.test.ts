import { describe, expect, it } from 'vitest';

import { pruneSelectionToScene } from '@/components/scene/scene-selection-prune';
import {
  addPrimitive,
  addToken,
  makeRect,
  makeToken,
  type SceneRecord,
  type SceneSelection,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

/**
 * Выделение после undo/redo: исчезнувшие id (части разреза, дубликаты,
 * результат булевой операции) убираются, живые — сохраняются, а исходный
 * объект выделения возвращается без лишнего рендера, когда всё на месте.
 */

const RECT_ID = 'sp_AAAAAAAAAA';
const TOKEN_ID = 'tk_AAAAAAAAAA';

function baseScene(): SceneRecord {
  const rect = {
    ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    id: RECT_ID,
  };
  const token = {
    ...makeToken(TEST_SCENE_GRID, { x: 8, y: 8 }, { label: 'Mira' }),
    id: TOKEN_ID,
  };
  return addToken(addPrimitive(makeTestScene(), rect), token);
}

describe('pruneSelectionToScene', () => {
  it('пустое выделение и выделение без исчезнувших id возвращаются как есть', () => {
    const scene = baseScene();
    expect(pruneSelectionToScene(scene, null)).toBeNull();
    const single: SceneSelection = { kind: 'primitive', ids: [RECT_ID] };
    expect(pruneSelectionToScene(scene, single)).toBe(single);
    const token: SceneSelection = { kind: 'token', id: TOKEN_ID };
    expect(pruneSelectionToScene(scene, token)).toBe(token);
    const mixed: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [RECT_ID],
      tokenIds: [TOKEN_ID],
    };
    expect(pruneSelectionToScene(scene, mixed)).toBe(mixed);
  });

  it('убирает исчезнувшие примитивы и токены, сохраняя вид остатка', () => {
    const scene = baseScene();
    expect(
      pruneSelectionToScene(scene, {
        kind: 'primitive',
        ids: [RECT_ID, 'sp_MISSING000'],
      }),
    ).toEqual({ kind: 'primitive', ids: [RECT_ID] });
    expect(
      pruneSelectionToScene(scene, {
        kind: 'mixed',
        primitiveIds: ['sp_MISSING000'],
        tokenIds: [TOKEN_ID, 'tk_MISSING000'],
      }),
    ).toEqual({ kind: 'token', id: TOKEN_ID });
    expect(
      pruneSelectionToScene(scene, {
        kind: 'primitive',
        ids: ['sp_MISSING000'],
      }),
    ).toBeNull();
  });
});
