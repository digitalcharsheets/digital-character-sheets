import { describe, expect, it } from 'vitest';

import { sceneSaveBlockReason } from '@/components/scene/scene-save-errors';
import {
  addToken,
  duplicateTokens,
  normalizeSceneRecord,
  parseScenePatch,
  parseSceneValue,
  type SceneRecord,
  type SceneToken,
  type SceneTokenKind,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: PC TOKEN LINK RULE ─────────────────────────────────────────
 * Один лист персонажа — один связанный PC-токен на сцену. Несвязанные PC
 * (ручные HP) и NPC/враги не ограничены; дубликат связанного PC теряет
 * привязку, иначе редактор создавал бы заведомо несохраняемую сцену.
 * Ограничение действует на запись/PATCH; старые сцены с дублями читаются.
 */

function token(
  id: string,
  kind: SceneTokenKind,
  characterId?: string,
): SceneToken {
  return {
    id,
    kind,
    ...(characterId === undefined ? {} : { characterId }),
    label: id,
    x: 1,
    y: 1,
    size: 1,
    visible: true,
    showHp: kind === 'pc',
  };
}

function sceneWith(...tokens: SceneToken[]): SceneRecord {
  return { ...makeTestScene(), tokens };
}

describe('уникальность связанного PC-токена', () => {
  it('запрещает два PC-токена с одним characterId при записи', () => {
    const scene = sceneWith(
      token('tk_AAAAAAAAAA', 'pc', 'ch_pc123'),
      token('tk_BBBBBBBBBB', 'pc', 'ch_pc123'),
    );
    expect(() => parseSceneValue(scene, null, true)).toThrow(
      'token.characterId is already linked to another pc token',
    );
    expect(sceneSaveBlockReason(scene)).toBe('invalid_scene');
  });

  it('старые сцены с дублем читаются с диска, чтобы не уйти в карантин', () => {
    const scene = sceneWith(
      token('tk_AAAAAAAAAA', 'pc', 'ch_pc123'),
      token('tk_BBBBBBBBBB', 'pc', 'ch_pc123'),
    );
    expect(() => parseSceneValue(scene, null, false)).not.toThrow();
    const legacy = normalizeSceneRecord(scene);
    expect(legacy).not.toBeNull();
    expect(legacy?.tokens).toHaveLength(2);
    expect(legacy?.tokens.map((item) => item.characterId)).toEqual([
      'ch_pc123',
      'ch_pc123',
    ]);
  });

  it('PATCH-кандидат с дублем отклоняется финальным разбором', () => {
    const base = makeTestScene();
    const patch = parseScenePatch(
      {
        tokens: [
          token('tk_AAAAAAAAAA', 'pc', 'ch_pc123'),
          token('tk_BBBBBBBBBB', 'pc', 'ch_pc123'),
        ],
      },
      TEST_SCENE_GRID,
    );
    expect(patch.tokens).toHaveLength(2);
    // Так же собирает кандидата updatePartyScene перед parseSceneValue.
    expect(() =>
      parseSceneValue({ ...base, tokens: patch.tokens! }, null, true),
    ).toThrow(/token\.characterId/);
  });

  it('разрешает PC с разными листами и несвязанные PC', () => {
    const scene = sceneWith(
      token('tk_AAAAAAAAAA', 'pc', 'ch_pc123'),
      token('tk_BBBBBBBBBB', 'pc', 'ch_pc456'),
      token('tk_CCCCCCCCCC', 'pc'),
      token('tk_DDDDDDDDDD', 'pc'),
    );
    expect(() => parseSceneValue(scene, null, true)).not.toThrow();
  });

  it('правило не распространяется на NPC и врагов', () => {
    const scene = sceneWith(
      token('tk_AAAAAAAAAA', 'pc', 'ch_pc123'),
      token('tk_BBBBBBBBBB', 'enemy', 'ch_pc123'),
      token('tk_CCCCCCCCCC', 'npc', 'ch_pc123'),
      token('tk_DDDDDDDDDD', 'npc', 'ch_pc123'),
    );
    expect(() => parseSceneValue(scene, null, true)).not.toThrow();
    // Два врага с одним листом тоже допустимы: ограничение только у PC.
    const enemies = sceneWith(
      token('tk_AAAAAAAAAA', 'enemy', 'ch_npc123'),
      token('tk_BBBBBBBBBB', 'enemy', 'ch_npc123'),
    );
    expect(() => parseSceneValue(enemies, null, true)).not.toThrow();
  });
});

describe('дубликат связанного PC-токена', () => {
  it('снимает привязку к листу и сохраняет ручные виталии копии', () => {
    const linked: SceneToken = {
      ...token('tk_AAAAAAAAAA', 'pc', 'ch_pc123'),
      memberId: 'm_AAAAAAAAAA',
      manualVitals: { current: 5, max: 10 },
    };
    const source = addToken(makeTestScene(), linked);
    expect(() => parseSceneValue(source, null, true)).not.toThrow();
    const { scene, ids } = duplicateTokens(source, [linked.id]);
    expect(ids).toHaveLength(1);
    const copy = scene.tokens.find((item) => item.id === ids[0])!;
    expect(copy).toMatchObject({
      kind: 'pc',
      x: 1.5,
      y: 1.5,
      showHp: true,
      manualVitals: { current: 5, max: 10 },
    });
    expect(copy).not.toHaveProperty('memberId');
    expect(copy).not.toHaveProperty('characterId');
    // Дубликат остаётся валидной сценой: два PC, но связан только один.
    expect(() => parseSceneValue(scene, null, true)).not.toThrow();
    expect(scene.tokens).toHaveLength(2);
  });
});
