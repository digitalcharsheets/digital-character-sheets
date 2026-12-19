import type { SceneRecord, SceneSelection } from '@/lib/scene';

import {
  RECT_A,
  RECT_B,
  T1,
  T2,
  T3,
  T4,
  tokenGroupBaseScene,
} from './scene-token-group-fixtures';

/**
 * ─── LANDMARK: SCENE TOKEN GROUP UI FIXTURES ──────────────────────────────
 * Общие данные unit-тестов UI токен-групп (выбор, `planTokenPress`,
 * `tokenPress`, рамка): T1+T2 в группе, T3/T4 и прямоугольники — вне групп.
 * Вынесено в support, чтобы два тестовых файла не дублировали сцену и
 * ожидаемые выделения (храповик `dedupe:check`).
 */

export const TOKEN_GROUP_ID = 'grp_AAAAAAAAAA';

const base = tokenGroupBaseScene();
export const GROUPED_SCENE: SceneRecord = {
  ...base,
  tokens: base.tokens.map((token) =>
    token.id === T1.id || token.id === T2.id
      ? { ...token, groupId: TOKEN_GROUP_ID }
      : token,
  ),
};

export const GROUP_SELECTION: Extract<SceneSelection, { kind: 'mixed' }> = {
  kind: 'mixed',
  primitiveIds: [],
  tokenIds: [T1.id, T2.id],
};
export const SINGLE_T1: SceneSelection = { kind: 'token', id: T1.id };
export const RECT_SELECTION: SceneSelection = {
  kind: 'primitive',
  ids: [RECT_A.id],
};

export const PLAIN_MODIFIERS = {
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
} as const;

export { RECT_A, RECT_B, T1, T2, T3, T4 };
