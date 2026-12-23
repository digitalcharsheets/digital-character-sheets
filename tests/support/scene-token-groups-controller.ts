import { addPrimitive, makeRect, type SceneRecord } from '@/lib/scene';

import {
  makeTestScene,
  mockApi,
  pressKey,
  putScene,
  renderController,
  SCENE_A_ID,
} from './scene-editor-harness';
import {
  GROUPED_SCENE,
  T1,
  T2,
  T3,
  TOKEN_GROUP_ID,
} from './scene-token-group-ui';

/**
 * ─── LANDMARK: SCENE TOKEN GROUP CONTROLLER FIXTURES ──────────────────────
 * Сцены для тестов контроллера токен-групп: групповая (T1+T2), у края
 * (T1 у левого, T2 у правого) и с инициативой для чистки при удалении.
 * Вынесено, чтобы тест контроллера оставался в лимите 400 строк.
 */

export function controllerGroupedScene(
  overrides: Partial<SceneRecord> = {},
): SceneRecord {
  return { ...GROUPED_SCENE, id: SCENE_A_ID, name: 'A', ...overrides };
}

/** T1 у левого края, T2 у правого: общий сдвиг вправо ограничен одной клеткой. */
export function controllerEdgeScene(): SceneRecord {
  return makeTestScene({
    id: SCENE_A_ID,
    name: 'A',
    tokens: [
      { ...T1, x: 2, y: 4, groupId: TOKEN_GROUP_ID },
      // Правый участник на 0.5 от края: два четверть-шага до x=23 (край).
      { ...T2, x: 22.5, y: 4, groupId: TOKEN_GROUP_ID },
    ],
  });
}

/** T1+T2 в группе, T3 вне группы; инициатива по всем трём. */
export function controllerInitiativeScene(): SceneRecord {
  const rect = {
    ...makeRect(GROUPED_SCENE.grid, { x: 8, y: 8 }, { x: 10, y: 10 }, 'floor')!,
    id: 'sp_AAAAAAAAAA',
  };
  return addPrimitive(
    makeTestScene({
      id: SCENE_A_ID,
      name: 'A',
      tokens: [
        { ...T1, groupId: TOKEN_GROUP_ID },
        { ...T2, groupId: TOKEN_GROUP_ID },
        T3,
      ],
      initiative: {
        enabled: true,
        round: 1,
        turnTokenId: T1.id,
        entries: [
          { tokenId: T1.id, value: 12 },
          { tokenId: T2.id, value: 9 },
          { tokenId: T3.id, value: 5 },
        ],
      },
    }),
    rect,
  );
}

export function tokenGroupIds(
  scene: SceneRecord | null,
): Array<string | undefined> {
  return (scene?.tokens ?? []).map((token) => token.groupId);
}

/** Поставить сцену на in-memory сервер, замокать API и отрендерить контроллер. */
export async function renderControllerWithScene(scene: SceneRecord) {
  putScene(scene);
  mockApi();
  return renderController();
}

/** Ctrl+G (или Ctrl+Shift+G с `shift`) на `window`/`body`. */
export function pressGroupKey(
  target: EventTarget,
  shift = false,
): KeyboardEvent {
  return pressKey(target, {
    key: shift ? 'G' : 'g',
    code: 'KeyG',
    ctrlKey: true,
    ...(shift ? { shiftKey: true } : {}),
  });
}
