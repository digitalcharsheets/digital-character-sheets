import { describe, expect, it } from 'vitest';

import {
  planSceneDuplicate,
  type SceneInitiative,
  type SceneToken,
} from '@/lib/scene';

import {
  CLIP_IDS,
  clipboardScene,
} from '@tests/support/scene-clipboard-fixtures';
import {
  asRecord,
  expectValid,
  sourceScene,
} from '@tests/support/scene-duplicate-fixtures';

/**
 * Дубликат сцены (G5.3), дополнительные сценарии: повторное дублирование
 * `(copy) (copy)`, пустая сцена, legacy-дубль PC-листа и ремап инициативы
 * (осиротевшие строки, turnTokenId вне строк). Основной план — в
 * `scene-duplicate.test.ts`.
 */

describe('planSceneDuplicate: дополнительные сценарии', () => {
  it('повторное дублирование: имя (copy) (copy), новые id на каждом шаге', () => {
    const first = planSceneDuplicate(sourceScene());
    const firstRecord = asRecord(first);
    const second = planSceneDuplicate(firstRecord);
    expect(second.name).toBe('Зал (copy) (copy)');
    expect(
      second.primitives.every(
        (p) => !first.primitives.some((q) => q.id === p.id),
      ),
    ).toBe(true);
    expect(
      second.tokens.every((t) => !first.tokens.some((q) => q.id === t.id)),
    ).toBe(true);
    const newPc = second.tokens[0].id;
    expect(second.initiative?.turnTokenId).toBe(newPc);
    expect(second.initiative?.entries[0]).toEqual({
      tokenId: newPc,
      value: 18,
    });
    expectValid(asRecord(second, 'sc_0000000001'));
  });

  it('дубликат пустой сцены: без инициативы и токенов, скрыт от игроков', () => {
    const source = clipboardScene({ primitives: [], tokens: [] });
    const plan = planSceneDuplicate(source);
    expect(plan).toEqual({
      name: 'Зал (copy)',
      grid: source.grid,
      background: source.background,
      texture: source.texture,
      primitives: [],
      tokens: [],
      visibleToPlayers: false,
    });
    expectValid(asRecord(plan));
  });

  it('снимает ссылки у дубля PC-листа в legacy-источнике', () => {
    const source = clipboardScene({
      primitives: [],
      tokens: [
        {
          id: 'tk_0000000001',
          kind: 'pc',
          memberId: CLIP_IDS.pcMember,
          characterId: 'char_dup',
          label: 'Первый',
          x: 1,
          y: 1,
          size: 1,
          visible: true,
          showHp: true,
        },
        {
          id: 'tk_0000000002',
          kind: 'pc',
          memberId: CLIP_IDS.pcMember,
          characterId: 'char_dup',
          label: 'Второй',
          x: 2,
          y: 2,
          size: 1,
          visible: true,
          showHp: true,
        },
        {
          id: 'tk_0000000003',
          kind: 'npc',
          characterId: 'char_dup',
          label: 'NPC',
          x: 3,
          y: 3,
          size: 1,
          visible: true,
          showHp: false,
        },
      ],
    });
    const plan = planSceneDuplicate(source);
    expect(plan.tokens[0]).toMatchObject({
      memberId: CLIP_IDS.pcMember,
      characterId: 'char_dup',
    });
    expect(plan.tokens[1].memberId).toBeUndefined();
    expect(plan.tokens[1].characterId).toBeUndefined();
    expect(plan.tokens[2].characterId).toBe('char_dup');
    expectValid(asRecord(plan));
  });

  it('ремапит инициативу: осиротевшие строки отбрасываются, turnTokenId вне строк → null', () => {
    const tokens: SceneToken[] = [
      {
        id: 'tk_0000000001',
        kind: 'pc',
        label: 'Герой',
        x: 1,
        y: 1,
        size: 1,
        visible: true,
        showHp: false,
      },
      {
        id: 'tk_0000000002',
        kind: 'enemy',
        label: 'Враг',
        x: 3,
        y: 3,
        size: 1,
        visible: true,
        showHp: false,
      },
    ];
    const withOrphan: SceneInitiative = {
      enabled: true,
      round: 2,
      turnTokenId: 'tk_0000000099',
      entries: [
        { tokenId: 'tk_0000000001', value: 12 },
        { tokenId: 'tk_0000000099', value: 99 },
      ],
    };
    const orphanPlan = planSceneDuplicate(
      clipboardScene({ primitives: [], tokens, initiative: withOrphan }),
    );
    expect(orphanPlan.initiative?.entries).toEqual([
      { tokenId: orphanPlan.tokens[0].id, value: 12 },
    ]);
    expect(orphanPlan.initiative?.turnTokenId).toBeNull();
    expectValid(asRecord(orphanPlan));

    const turnOutsideEntries = planSceneDuplicate(
      clipboardScene({
        primitives: [],
        tokens,
        initiative: {
          enabled: true,
          round: 1,
          turnTokenId: 'tk_0000000001',
          entries: [{ tokenId: 'tk_0000000002', value: 4 }],
        },
      }),
    );
    expect(turnOutsideEntries.initiative?.turnTokenId).toBeNull();
    expect(turnOutsideEntries.initiative?.entries).toEqual([
      { tokenId: turnOutsideEntries.tokens[1].id, value: 4 },
    ]);
    expectValid(asRecord(turnOutsideEntries));
  });
});
