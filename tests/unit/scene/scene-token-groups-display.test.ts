import { describe, expect, it } from 'vitest';

import { toDisplaySceneView, toPlayerSceneRecord } from '@/lib/parties';
import type { DisplaySceneView } from '@/lib/parties/shared';
import {
  addPrimitive,
  addToken,
  groupPrimitives,
  groupTokens,
  makeRect,
  toRenderModelFromRecord,
} from '@/lib/scene';

import { testToken } from '@tests/support/curve-validation-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from '@tests/support/scene-fixtures';

/**
 * Граница payload (v10): `groupId` токена — GM-служебное поле. Оно не уходит
 * в display/player payload, не попадает в `toPlayerSceneRecord` и в
 * render-model (рендеры и occlusion `groupId` не читают), а `groupId`
 * примитивов переносится как есть: группы примитивов — отдельная сущность.
 * ТВ/игрок не меняются.
 */

const T1 = testToken({ id: 'tk_0000000001', x: 1, y: 1 });
const T2 = testToken({ id: 'tk_0000000002', x: 3, y: 1 });
const RECT_A = makeRect(GRID, { x: 1, y: 6 }, { x: 3, y: 8 }, 'floor')!;
const RECT_B = makeRect(GRID, { x: 5, y: 6 }, { x: 7, y: 8 }, 'floor')!;

function groupedScene() {
  let next = addPrimitive(addPrimitive(scene(), RECT_A), RECT_B);
  next = groupPrimitives(next, [RECT_A.id, RECT_B.id])!;
  next = addToken(addToken(next, T1), T2);
  return groupTokens(next, [T1.id, T2.id])!;
}

describe('display/player payload: groupId токена не уходит', () => {
  it('toDisplaySceneView: токены без groupId, примитивы с groupId как раньше', () => {
    const view = toDisplaySceneView(groupedScene());
    expect(view.tokens).toHaveLength(2);
    for (const token of view.tokens) {
      expect(token).not.toHaveProperty('groupId');
    }
    expect(view.primitives.map((primitive) => primitive.groupId)).toEqual([
      expect.any(String),
      expect.any(String),
    ]);
    expect(JSON.stringify(view.tokens)).not.toContain('groupId');
  });

  it('toPlayerSceneRecord: groupId токена не восстанавливается из allowlist-вида', () => {
    const source = groupedScene();
    const view = toDisplaySceneView(source);
    // Даже если в allowlist-вид подмешать лишнее поле, обратная сборка его
    // не переносит: поля токена перечисляются по allowlist.
    const polluted = {
      ...view,
      tokens: view.tokens.map((token) => ({
        ...token,
        groupId: 'grp_0000000009',
      })),
    } as unknown as DisplaySceneView;
    const record = toPlayerSceneRecord(polluted, {
      createdAt: source.createdAt,
      updatedAt: source.updatedAt,
    });
    expect(record.v).toBe(11);
    for (const token of record.tokens) {
      expect(token).not.toHaveProperty('groupId');
    }
    expect(JSON.stringify(record.tokens)).not.toContain('groupId');
    // Примитивы переносятся как есть — группа примитивов сохраняется.
    expect(record.primitives.map((primitive) => primitive.groupId)).toEqual(
      view.primitives.map((primitive) => primitive.groupId),
    );
  });

  it('render-model: токены без groupId, примитивы и рендер не меняются', () => {
    const source = groupedScene();
    const model = toRenderModelFromRecord(source);
    for (const token of model.tokens) {
      expect(token).not.toHaveProperty('groupId');
      expect(token.presentation.color).toBeTruthy();
    }
    expect(JSON.stringify(model.tokens)).not.toContain('groupId');
    expect(model.primitives[0].groupId).toBe(source.primitives[0].groupId);
    // Токен-группа не меняет рендер: токены идут в том же порядке и виде.
    expect(model.tokens.map((token) => token.id)).toEqual(
      source.tokens.map((token) => token.id),
    );
  });
});
