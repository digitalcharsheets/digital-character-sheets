import { describe, expect, it } from 'vitest';

import {
  countScenePoints,
  getSceneTemplate,
  instantiateSceneTemplate,
  parseSceneValue,
  parseTemplateContent,
  SCENE_LIMITS,
  SCENE_TEMPLATE_IDS,
  SCENE_TEMPLATES,
  SceneTemplateError,
  type ScenePrimitive,
  type SceneRecord,
  type SceneTemplate,
} from '@/lib/scene';
import {
  isSceneGroupId,
  isScenePrimitiveId,
  isSceneTokenId,
} from '@/lib/storage/shared';

import {
  expectPrimitiveOnHalfGrid,
  expectTokenOnHalfGrid,
  makeTestScene,
} from '@tests/support/scene-fixtures';

/**
 * Встроенные пресеты сцены (G5.3): валидные v9-сцены в лимитах, без
 * порталов/инициативы и без привязок к листам; `instantiateSceneTemplate`
 * выдаёт новые id и сохраняет плоские группы.
 */

function sceneFromTemplate(template: SceneTemplate): SceneRecord {
  return makeTestScene({
    name: template.title,
    grid: template.grid,
    background: template.background,
    texture: template.texture,
    primitives: template.primitives,
    tokens: template.tokens,
  });
}

describe('встроенные шаблоны сцены', () => {
  it('объявляет ровно пять пресетов в стабильном порядке', () => {
    expect(SCENE_TEMPLATE_IDS).toEqual([
      'empty',
      'room',
      'corridor',
      'arena',
      'camp',
    ]);
    expect(SCENE_TEMPLATES.map((template) => template.id)).toEqual([
      ...SCENE_TEMPLATE_IDS,
    ]);
    for (const template of SCENE_TEMPLATES) {
      expect(getSceneTemplate(template.id)).toBe(template);
      expect(template.title.trim().length).toBeGreaterThan(0);
      expect(template.title.length).toBeLessThanOrEqual(SCENE_LIMITS.nameChars);
      expect(template.description.trim().length).toBeGreaterThan(0);
    }
    expect(getSceneTemplate('unknown')).toBeUndefined();
  });

  it('каждый пресет — валидная v9-сцена в лимитах, без порталов и ссылок', () => {
    for (const template of SCENE_TEMPLATES) {
      const parsed = parseTemplateContent(template);
      expect(parsed, template.id).not.toBeNull();
      const record = sceneFromTemplate(template);
      expect(() => parseSceneValue(record, null, true)).not.toThrow();
      expect(record.primitives.length).toBeLessThanOrEqual(
        SCENE_LIMITS.primitivesPerScene,
      );
      expect(record.tokens.length).toBeLessThanOrEqual(
        SCENE_LIMITS.tokensPerScene,
      );
      expect(countScenePoints(record.primitives)).toBeLessThanOrEqual(
        SCENE_LIMITS.totalPointsPerScene,
      );
      expect(record.portals).toBeUndefined();
      expect(record.initiative).toBeUndefined();
      for (const token of record.tokens) {
        expect(token.memberId, template.id).toBeUndefined();
        expect(token.characterId, template.id).toBeUndefined();
      }
    }
  });

  it('геометрия и токены лежат на сетке 0.5 и в пределах сетки', () => {
    for (const template of SCENE_TEMPLATES) {
      for (const primitive of template.primitives) {
        expectPrimitiveOnHalfGrid(primitive, template.grid);
      }
      for (const token of template.tokens) {
        expectTokenOnHalfGrid(token, template.grid);
      }
    }
  });

  it('плоские группы пресетов состоят минимум из двух участников', () => {
    for (const template of SCENE_TEMPLATES) {
      const counts = new Map<string, number>();
      for (const primitive of template.primitives) {
        expect(isScenePrimitiveId(primitive.id), primitive.id).toBe(true);
        if (primitive.groupId === undefined) continue;
        expect(isSceneGroupId(primitive.groupId), primitive.groupId).toBe(true);
        counts.set(primitive.groupId, (counts.get(primitive.groupId) ?? 0) + 1);
      }
      for (const [groupId, count] of counts) {
        expect(count, `${template.id}/${groupId}`).toBeGreaterThanOrEqual(2);
      }
      for (const token of template.tokens) {
        expect(isSceneTokenId(token.id), token.id).toBe(true);
        expect(token.visible).toBe(true);
        expect(token.manualVitals).toBeDefined();
      }
    }
  });

  it('«Пустая» — пустые массивы и дефолтная сетка 24×16', () => {
    const empty = getSceneTemplate('empty');
    expect(empty).toBeDefined();
    expect(empty?.primitives).toEqual([]);
    expect(empty?.tokens).toEqual([]);
    expect(empty?.grid).toEqual({ cols: 24, rows: 16, unit: 'ft', size: 5 });
  });

  it('«Комната» — стены-группа, дверь, колонны и стол; «Коридор» — 24×8', () => {
    const room = getSceneTemplate('room');
    const roomWalls = room?.primitives.filter(
      (primitive) => primitive.kind !== 'label' && primitive.role === 'wall',
    );
    expect(roomWalls?.length).toBeGreaterThanOrEqual(4);
    expect(
      room?.primitives.some(
        (primitive) => primitive.kind !== 'label' && primitive.role === 'door',
      ),
    ).toBe(true);
    expect(room?.primitives.filter((p) => p.groupId !== undefined).length).toBe(
      7,
    );

    const corridor = getSceneTemplate('corridor');
    expect(corridor?.grid).toEqual({
      cols: 24,
      rows: 8,
      unit: 'ft',
      size: 5,
    });
    expect(
      corridor?.primitives.some(
        (primitive) =>
          primitive.kind !== 'label' && primitive.role === 'hazard',
      ),
    ).toBe(true);
  });

  it('room/corridor: дверные проёмы не перекрыты area-стенами', () => {
    for (const id of ['room', 'corridor'] as const) {
      const template = getSceneTemplate(id);
      if (!template) throw new Error(`${id} template missing`);
      const rects = template.primitives.filter(
        (primitive): primitive is Extract<ScenePrimitive, { kind: 'rect' }> =>
          primitive.kind === 'rect',
      );
      const walls = rects.filter((primitive) => primitive.role === 'wall');
      const doors = rects.filter((primitive) => primitive.role === 'door');
      expect(doors.length, `${id}: двери`).toBeGreaterThan(0);
      for (const door of doors) {
        for (const wall of walls) {
          const overlapX =
            Math.min(door.x + door.w, wall.x + wall.w) -
            Math.max(door.x, wall.x);
          const overlapY =
            Math.min(door.y + door.h, wall.y + wall.h) -
            Math.max(door.y, wall.y);
          expect(
            overlapX > 0.001 && overlapY > 0.001,
            `${id}: дверь ${door.id} перекрыта стеной ${wall.id}`,
          ).toBe(false);
        }
      }
    }
  });

  it('«Арена» — враг 2×2 с HP, «Лагерь» — бумага и два NPC с HP', () => {
    const arena = getSceneTemplate('arena');
    expect(arena?.grid.cols).toBe(24);
    expect(arena?.grid.rows).toBe(24);
    expect(arena?.tokens).toHaveLength(1);
    expect(arena?.tokens[0]).toMatchObject({
      kind: 'enemy',
      size: 2,
      showHp: true,
      manualVitals: { current: 18, max: 24 },
    });

    const camp = getSceneTemplate('camp');
    expect(camp?.background).toBe('paper');
    expect(camp?.texture).toBe('soft');
    expect(camp?.tokens).toHaveLength(2);
    expect(camp?.tokens.every((token) => token.kind === 'npc')).toBe(true);
    expect(camp?.tokens.every((token) => token.showHp === true)).toBe(true);
  });
});

describe('instantiateSceneTemplate', () => {
  it('выдаёт новые id при каждом вызове и сохраняет z-порядок и группы', () => {
    const template = getSceneTemplate('room');
    if (!template) throw new Error('room template missing');
    const first = instantiateSceneTemplate('room');
    const second = instantiateSceneTemplate(template);

    expect(first.name).toBe(template.title);
    expect(first.primitives).toHaveLength(template.primitives.length);
    expect(first.primitives.map((p) => p.kind)).toEqual(
      template.primitives.map((p) => p.kind),
    );
    const firstIds = new Set(first.primitives.map((p) => p.id));
    const secondIds = new Set(second.primitives.map((p) => p.id));
    for (const id of firstIds) {
      expect(secondIds.has(id)).toBe(false);
      expect(isScenePrimitiveId(id)).toBe(true);
    }
    const templateIds = new Set(template.primitives.map((p) => p.id));
    for (const id of firstIds) expect(templateIds.has(id)).toBe(false);

    // Группа стен (4) и колонн (2) пересобрана с новыми grp_ и тем же составом.
    const groupSizes = (payload: typeof first) => {
      const counts = new Map<string, number>();
      for (const primitive of payload.primitives) {
        if (primitive.groupId === undefined) continue;
        expect(isSceneGroupId(primitive.groupId)).toBe(true);
        counts.set(primitive.groupId, (counts.get(primitive.groupId) ?? 0) + 1);
      }
      return [...counts.values()].sort((a, b) => a - b);
    };
    expect(groupSizes(first)).toEqual([2, 5]);
    expect(groupSizes(second)).toEqual([2, 5]);
    const firstGroups = new Set(
      first.primitives.map((p) => p.groupId).filter(Boolean),
    );
    const secondGroups = new Set(
      second.primitives.map((p) => p.groupId).filter(Boolean),
    );
    for (const groupId of firstGroups) {
      expect(secondGroups.has(groupId)).toBe(false);
    }
  });

  it('payload собирает валидную сцену через create + PATCH', () => {
    for (const id of SCENE_TEMPLATE_IDS) {
      const payload = instantiateSceneTemplate(id, { name: `Сцена ${id}` });
      const record = makeTestScene({
        name: payload.name,
        grid: payload.grid,
        background: payload.background,
        texture: payload.texture,
        primitives: payload.primitives,
        tokens: payload.tokens,
      });
      expect(() => parseSceneValue(record, null, true), id).not.toThrow();
      expect(JSON.parse(JSON.stringify(payload))).toEqual(payload);
    }
  });

  it('снимает привязки memberId/characterId и одиночные группы', () => {
    const room = getSceneTemplate('room');
    if (!room) throw new Error('room template missing');
    const withLinks: SceneTemplate = {
      ...room,
      primitives: room.primitives.map((primitive, index) =>
        index === 0 ? { ...primitive, groupId: 'grp_0000000000' } : primitive,
      ),
      tokens: [
        {
          id: 'tk_0000000001',
          kind: 'pc',
          memberId: 'm_0000000000',
          characterId: 'char_1',
          label: 'Герой',
          x: 2,
          y: 2,
          size: 1,
          visible: true,
          showHp: true,
        },
      ],
    };
    const payload = instantiateSceneTemplate(withLinks);
    expect(payload.tokens).toHaveLength(1);
    expect(payload.tokens[0].memberId).toBeUndefined();
    expect(payload.tokens[0].characterId).toBeUndefined();
    expect(isSceneTokenId(payload.tokens[0].id)).toBe(true);
    // Одиночная группа (единственный участник) отброшена.
    expect(payload.primitives[0].groupId).toBeUndefined();
  });

  it('проверяет имя и неизвестный id', () => {
    expect(instantiateSceneTemplate('arena', { name: '  Турнир  ' }).name).toBe(
      'Турнир',
    );
    expect(() => instantiateSceneTemplate('arena', { name: '   ' })).toThrow(
      SceneTemplateError,
    );
    expect(() =>
      instantiateSceneTemplate('arena', { name: 'x'.repeat(81) }),
    ).toThrow(/longer than 80/);
    expect(() => instantiateSceneTemplate('missing' as 'empty')).toThrow(
      SceneTemplateError,
    );
    try {
      instantiateSceneTemplate('missing' as 'empty');
    } catch (error) {
      expect((error as SceneTemplateError).code).toBe('unknown-template');
    }
  });
});

describe('parseTemplateContent', () => {
  it('отклоняет битое содержимое и игнорирует лишние поля', () => {
    expect(parseTemplateContent(null)).toBeNull();
    expect(parseTemplateContent({})).toBeNull();
    expect(
      parseTemplateContent({
        grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
        background: 'stone-dark',
        texture: 'off',
        primitives: [{ id: 'sp_bad', kind: 'rect' }],
        tokens: [],
      }),
    ).toBeNull();
    expect(
      parseTemplateContent({
        grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
        background: 'stone-dark',
        texture: 'off',
        primitives: [],
        tokens: [{ id: 'tk_bad', kind: 'dragon' }],
      }),
    ).toBeNull();
    const valid = getSceneTemplate('empty');
    if (!valid) throw new Error('empty template missing');
    const parsed = parseTemplateContent({
      ...valid,
      name: 'Игнорируется',
      portals: [{ id: 'po_0000000000', targetSceneId: 'sc_0000000000' }],
      initiative: { enabled: true, round: 1, turnTokenId: null, entries: [] },
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.primitives).toEqual([]);
    expect(parsed?.tokens).toEqual([]);
    expect(
      (parsed as unknown as Record<string, unknown>).portals,
    ).toBeUndefined();
    expect(
      (parsed as unknown as Record<string, unknown>).initiative,
    ).toBeUndefined();
  });
});

describe('wallMode встроенных шаблонов', () => {
  it('room/corridor: стены и колонны area; arena: кольцо line, колонны area; camp без стен', () => {
    for (const id of ['room', 'corridor'] as const) {
      const template = getSceneTemplate(id);
      if (!template) throw new Error(`${id} missing`);
      for (const primitive of template.primitives) {
        if (primitive.kind !== 'label' && primitive.role === 'wall') {
          expect(primitive.wallMode, `${id}:${primitive.id}`).toBe('area');
        }
      }
    }
    const arena = getSceneTemplate('arena');
    if (!arena) throw new Error('arena missing');
    const walls = arena.primitives.filter(
      (primitive) => primitive.kind !== 'label' && primitive.role === 'wall',
    );
    expect(walls).toHaveLength(5);
    expect(walls[0]).toMatchObject({ rx: 10.5, wallMode: 'line' });
    for (const primitive of walls.slice(1)) {
      expect(primitive).toMatchObject({ wallMode: 'area' });
    }
    const camp = getSceneTemplate('camp');
    if (!camp) throw new Error('camp missing');
    expect(
      camp.primitives.some(
        (primitive) => primitive.kind !== 'label' && primitive.role === 'wall',
      ),
    ).toBe(false);
  });
});
