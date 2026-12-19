import {
  addPrimitive,
  addToken,
  makeRect,
  parseSceneValue,
  type SceneRecord,
} from '@/lib/scene';

import { testToken } from './curve-validation-shapes';
import {
  TEST_SCENE_GRID as GRID,
  makeTestScene as scene,
} from './scene-fixtures';

/**
 * Общая основа тестов токен-групп v10: сцена с четырьмя токенами (две
 * будущие пары) и двумя примитивами, плюс проверка strict-разбором. Вынесено
 * в support, чтобы тесты групп, переноса и шаблонов не дублировали фикстуру
 * (храповик `dedupe:check`).
 */

export const TOKEN_GROUP_RE = /^grp_[0-9A-HJKMNP-TV-Z]{10}$/;

export const T1 = testToken({ id: 'tk_0000000001', x: 1, y: 1, label: 'А' });
export const T2 = testToken({ id: 'tk_0000000002', x: 3, y: 1, label: 'Б' });
export const T3 = testToken({ id: 'tk_0000000003', x: 5, y: 1, label: 'В' });
export const T4 = testToken({ id: 'tk_0000000004', x: 7, y: 1, label: 'Г' });
export const RECT_A = makeRect(GRID, { x: 1, y: 6 }, { x: 3, y: 8 }, 'floor')!;
export const RECT_B = makeRect(GRID, { x: 5, y: 6 }, { x: 7, y: 8 }, 'floor')!;

export function tokenGroupBaseScene(): SceneRecord {
  let next = scene();
  for (const token of [T1, T2, T3, T4]) next = addToken(next, token);
  return addPrimitive(addPrimitive(next, RECT_A), RECT_B);
}

export function tokenByLabel(
  record: Pick<SceneRecord, 'tokens'>,
  label: string,
) {
  return record.tokens.find((token) => token.label === label)!;
}

export function acceptsScene(record: SceneRecord): boolean {
  try {
    parseSceneValue(record, null, true);
    return true;
  } catch {
    return false;
  }
}
