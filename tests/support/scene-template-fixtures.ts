import { userTemplateFromScene } from '@/lib/scene';

import { makeTestScene } from './scene-fixtures';

/**
 * Общие фикстуры пользовательских шаблонов (G5.3): in-memory/падающее
 * хранилище и сцена с плоской группой стен, связанными PC/NPC и видимостью.
 */

export const PARTY = 'p_AAAAAAAAAA';
export const OTHER_PARTY = 'p_BBBBBBBBBB';
export const FIXED_NOW = '2026-12-19T10:00:00.000Z';

export function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

export function throwingStorage() {
  const fail = (): never => {
    throw new Error('storage unavailable');
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

export function templateFromScene(
  overrides: Parameters<typeof makeTestScene>[0] = {},
) {
  const scene = makeTestScene({
    name: 'Тронный зал',
    primitives: [
      {
        id: 'sp_0000000001',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 10,
        h: 8,
      },
      {
        id: 'sp_0000000002',
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 1,
        y: 1,
        w: 10,
        h: 0.5,
        groupId: 'grp_0000000001',
      },
      {
        id: 'sp_0000000003',
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 1,
        y: 8.5,
        w: 10,
        h: 0.5,
        groupId: 'grp_0000000001',
      },
    ],
    tokens: [
      {
        id: 'tk_0000000001',
        kind: 'pc',
        memberId: 'm_0000000000',
        characterId: 'char_a',
        label: 'Герой',
        x: 3,
        y: 3,
        size: 1,
        visible: true,
        showHp: true,
        manualVitals: { current: 7, max: 10 },
      },
      {
        id: 'tk_0000000002',
        kind: 'npc',
        characterId: 'char_b',
        label: 'Страж',
        x: 5,
        y: 5,
        size: 2,
        visible: false,
        showHp: false,
      },
    ],
    ...overrides,
  });
  return userTemplateFromScene(scene, {
    id: 'tpl_0000000000',
    now: FIXED_NOW,
    description: '  Зал для приёмов  ',
  });
}
