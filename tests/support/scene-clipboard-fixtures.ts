import { expect } from 'vitest';

import {
  parseSceneValue,
  ScenePoint,
  ScenePrimitive,
  SceneRecord,
  SceneToken,
  type SceneGrid,
} from '@/lib/scene';

import { makeTestScene } from './scene-fixtures';

/**
 * Общие фикстуры буфера сцены: сцена с плоской группой из трёх стен,
 * одиночной фигурой, меткой и тремя токенами (связанный PC, связанный NPC,
 * несвязанный враг), плюс генераторы для проверки клэмпа и лимитов.
 */

export const CLIP_IDS = {
  floor: 'sp_0000000001',
  wallTop: 'sp_0000000002',
  wallBottom: 'sp_0000000003',
  wallLeft: 'sp_0000000004',
  crate: 'sp_0000000005',
  label: 'sp_0000000006',
  pc: 'tk_0000000001',
  npc: 'tk_0000000002',
  enemy: 'tk_0000000003',
  pcMember: 'm_0000000000',
  pcCharacter: 'char_a',
  npcCharacter: 'char_b',
  wallsGroup: 'grp_0000000001',
} as const;

export const SMALL_GRID: SceneGrid = {
  cols: 16,
  rows: 12,
  unit: 'ft',
  size: 5,
};

export function clipboardScene(
  overrides: Partial<SceneRecord> = {},
): SceneRecord {
  return makeTestScene({
    name: 'Зал',
    primitives: [
      {
        id: CLIP_IDS.floor,
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 6,
        h: 4,
      },
      {
        id: CLIP_IDS.wallTop,
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 1,
        y: 1,
        w: 6,
        h: 0.5,
        groupId: CLIP_IDS.wallsGroup,

        wallMode: 'line',
      },
      {
        id: CLIP_IDS.wallBottom,
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 1,
        y: 4.5,
        w: 6,
        h: 0.5,
        groupId: CLIP_IDS.wallsGroup,

        wallMode: 'line',
      },
      {
        id: CLIP_IDS.wallLeft,
        kind: 'rect',
        role: 'wall',
        opacity: 1,
        x: 1,
        y: 1.5,
        w: 0.5,
        h: 3,
        groupId: CLIP_IDS.wallsGroup,

        wallMode: 'line',
      },
      {
        id: CLIP_IDS.crate,
        kind: 'rect',
        role: 'decor',
        opacity: 0.8,
        x: 8,
        y: 2,
        w: 1.5,
        h: 1.5,
      },
      {
        id: CLIP_IDS.label,
        kind: 'label',
        x: 2,
        y: 2,
        text: 'Зал',
        opacity: 1,
        size: 1.5,
      },
    ],
    tokens: [
      {
        id: CLIP_IDS.pc,
        kind: 'pc',
        memberId: CLIP_IDS.pcMember,
        characterId: CLIP_IDS.pcCharacter,
        label: 'Герой',
        x: 3,
        y: 3,
        size: 1,
        visible: true,
        showHp: true,
        manualVitals: { current: 5, max: 10 },
      },
      {
        id: CLIP_IDS.npc,
        kind: 'npc',
        characterId: CLIP_IDS.npcCharacter,
        label: 'Страж',
        x: 6,
        y: 6,
        size: 2,
        visible: true,
        showHp: false,
      },
      {
        id: CLIP_IDS.enemy,
        kind: 'enemy',
        label: 'Враг',
        x: 10,
        y: 10,
        size: 1,
        visible: true,
        showHp: true,
        manualVitals: { current: 3, max: 8 },
      },
    ],
    ...overrides,
  });
}

/** Полигон ровно из `count` точек на сетке 0.5 в пределах сцены (до 64). */
export function polygonOfPoints(
  id: string,
  count: number,
  grid: SceneGrid,
): ScenePrimitive {
  const points: ScenePoint[] = [];
  const perRow = 8;
  for (let index = 0; index < count; index += 1) {
    points.push({
      x: 0.5 + (index % perRow) * 0.5,
      y: 0.5 + Math.floor(index / perRow) * 0.5,
    });
  }
  const clamped = points.map((point) => ({
    x: Math.min(point.x, grid.cols),
    y: Math.min(point.y, grid.rows),
  }));
  return {
    id,
    kind: 'polygon',
    role: 'floor',
    opacity: 1,
    points: clamped,
  };
}

/** Набор валидных токенов для заполнения лимита 64. */
export function fillerTokens(count: number, grid: SceneGrid): SceneToken[] {
  const tokens: SceneToken[] = [];
  for (let index = 0; index < count; index += 1) {
    tokens.push({
      id: `tk_${String(index + 1).padStart(10, '0')}`,
      kind: 'npc',
      label: `NPC ${index}`,
      x: (index % Math.max(1, grid.cols - 1)) * 1,
      y: Math.floor(index / Math.max(1, grid.cols - 1)),
      size: 1,
      visible: true,
      showHp: false,
    });
  }
  return tokens;
}

/**
 * Набор валидных меток для заполнения лимита 300 примитивов: метка не тратит
 * бюджет точек (0), поэтому 300 меток остаются валидной сценой.
 */
export function fillerLabels(count: number, grid: SceneGrid): ScenePrimitive[] {
  const primitives: ScenePrimitive[] = [];
  const perRow = grid.cols * 2;
  for (let index = 0; index < count; index += 1) {
    primitives.push({
      id: `sp_${String(index + 1).padStart(10, '0')}`,
      kind: 'label',
      x: (index % perRow) * 0.5,
      y: Math.min(
        Math.floor(index / perRow) * 0.5,
        Math.max(0, grid.rows - 0.5),
      ),
      text: `L${index}`,
      opacity: 1,
    });
  }
  return primitives;
}

/** Участники стола-источника: связанный PC-токен ссылается на m_0000000000. */
export const MEMBERS: ReadonlySet<string> = new Set([CLIP_IDS.pcMember]);

/** Все id примитивов/токенов сцены-фикстуры (для copy/paste целиком). */
export const ALL_PRIMITIVE_IDS: string[] = [
  CLIP_IDS.floor,
  CLIP_IDS.wallTop,
  CLIP_IDS.wallBottom,
  CLIP_IDS.wallLeft,
  CLIP_IDS.crate,
  CLIP_IDS.label,
];
export const ALL_TOKEN_IDS: string[] = [
  CLIP_IDS.pc,
  CLIP_IDS.npc,
  CLIP_IDS.enemy,
];

/** Строгая проверка сцены после вставки (v9 + состав стола). */
export function expectClipboardSceneValid(
  scene: SceneRecord,
  members: ReadonlySet<string> = MEMBERS,
): void {
  expect(() =>
    parseSceneValue(scene, members as Set<string>, true),
  ).not.toThrow();
}

/** Пустая целевая сцена на сетке 16×12. */
export function emptyClipboardScene(
  overrides: Partial<SceneRecord> = {},
): SceneRecord {
  return clipboardScene({ primitives: [], tokens: [], ...overrides });
}
