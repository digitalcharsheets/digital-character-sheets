import { describe, expect, it } from 'vitest';

import {
  copySceneSelection,
  copySceneSelectionToJson,
  parseSceneValue,
  pasteSceneClipboard,
  SCENE_CLIPBOARD_KIND,
  SCENE_CLIPBOARD_VERSION,
  type SceneClipboardPayload,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

import {
  ALL_TOKEN_IDS,
  CLIP_IDS,
  clipboardScene,
  emptyClipboardScene,
  expectClipboardSceneValid,
  fillerLabels,
  fillerTokens,
  SMALL_GRID,
} from '@tests/support/scene-clipboard-fixtures';

/**
 * Буфер сцены (G5.3): ссылки на листы/участников при переносе между столами
 * и PC-конфликтах, JSON-строка как транспорт и отказы разбора. Копирование и
 * вставка в ту же сцену — в `scene-clipboard.test.ts`.
 */

const ALL_TOKENS = ALL_TOKEN_IDS;

function expectSceneUnchanged(before: SceneRecord, result: SceneRecord) {
  expect(result).toBe(before);
}

describe('pasteSceneClipboard: ссылки на листы и участников', () => {
  it('чужой стол (sameTable=false/по умолчанию) снимает memberId/characterId у всех токенов', () => {
    const source = clipboardScene();
    const target = clipboardScene({ tokens: [] });
    const payload = copySceneSelection(source, {
      kind: 'mixed',
      primitiveIds: [CLIP_IDS.floor],
      tokenIds: ALL_TOKENS,
    });
    for (const options of [{ sameTable: false }, {}]) {
      const result = pasteSceneClipboard(target, payload, options);
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.strippedLinks).toBe(2);
      const copies = result.scene.tokens;
      for (const token of copies) {
        expect(token.memberId).toBeUndefined();
        expect(token.characterId).toBeUndefined();
      }
      // Ручные виталии/видимость/HP остаются свойствами токена.
      expect(copies[0].manualVitals).toEqual({ current: 5, max: 10 });
      expect(copies[0].showHp).toBe(true);
      expect(copies[1].showHp).toBe(false);
      // Валидно в столе без участников: ссылки действительно сняты.
      expect(() =>
        parseSceneValue(result.scene, new Set(), true),
      ).not.toThrow();
      expect(copies.map((token) => token.kind)).toEqual(['pc', 'npc', 'enemy']);
    }
  });

  it('тот же стол: конфликт PC-листа снимает обе ссылки, NPC не конфликтует', () => {
    const scene = clipboardScene();
    const payload: SceneClipboardPayload = {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: [],
      tokens: [
        {
          id: 'tk_0000000009',
          kind: 'pc',
          memberId: CLIP_IDS.pcMember,
          characterId: CLIP_IDS.pcCharacter,
          label: 'Дубль героя',
          x: 2,
          y: 2,
          size: 1,
          visible: true,
          showHp: true,
        },
        {
          id: 'tk_0000000010',
          kind: 'pc',
          memberId: 'm_0000000001',
          characterId: 'char_c',
          label: 'Новый герой',
          x: 3,
          y: 2,
          size: 1,
          visible: true,
          showHp: true,
        },
        {
          id: 'tk_0000000011',
          kind: 'npc',
          characterId: CLIP_IDS.pcCharacter,
          label: 'NPC с тем же листом',
          x: 4,
          y: 2,
          size: 1,
          visible: true,
          showHp: false,
        },
      ],
    };
    const result = pasteSceneClipboard(scene, payload, { sameTable: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.strippedLinks).toBe(1);
    const copies = result.scene.tokens.slice(3);
    expect(copies[0].memberId).toBeUndefined();
    expect(copies[0].characterId).toBeUndefined();
    expect(copies[0].label).toBe('Дубль героя');
    expect(copies[1].memberId).toBe('m_0000000001');
    expect(copies[1].characterId).toBe('char_c');
    // Правило уникальности касается только PC: у NPC ссылка на лист остаётся.
    expect(copies[2].characterId).toBe(CLIP_IDS.pcCharacter);
    expect(result.scene.tokens[0].characterId).toBe(CLIP_IDS.pcCharacter);
    expectClipboardSceneValid(
      result.scene,
      new Set([CLIP_IDS.pcMember, 'm_0000000001']),
    );

    // Повторная вставка того же буфера: теперь конфликтуют и char_c, и PC
    // из первой копии; ссылки снимаются только у PC-дублей.
    const again = pasteSceneClipboard(result.scene, payload, {
      sameTable: true,
    });
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.strippedLinks).toBe(2);
    const second = again.scene.tokens.slice(6);
    expect(second[0].characterId).toBeUndefined();
    expect(second[1].memberId).toBeUndefined();
    expect(second[1].characterId).toBeUndefined();
    expect(second[2].characterId).toBe(CLIP_IDS.pcCharacter);
    expectClipboardSceneValid(
      again.scene,
      new Set([CLIP_IDS.pcMember, 'm_0000000001']),
    );
  });

  it('дубль PC-листа внутри самого буфера: ссылки остаются у первого', () => {
    const scene = emptyClipboardScene();
    const payload: SceneClipboardPayload = {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: [],
      tokens: [
        {
          id: 'tk_0000000001',
          kind: 'pc',
          memberId: 'm_0000000000',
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
          memberId: 'm_0000000000',
          characterId: 'char_dup',
          label: 'Второй',
          x: 2,
          y: 2,
          size: 1,
          visible: true,
          showHp: true,
        },
      ],
    };
    const result = pasteSceneClipboard(scene, payload, { sameTable: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.strippedLinks).toBe(1);
    expect(result.scene.tokens[0].memberId).toBe('m_0000000000');
    expect(result.scene.tokens[0].characterId).toBe('char_dup');
    expect(result.scene.tokens[1].memberId).toBeUndefined();
    expect(result.scene.tokens[1].characterId).toBeUndefined();
    expectClipboardSceneValid(result.scene, new Set(['m_0000000000']));
  });

  it('принимает JSON-строку как буфер (перенос между столами)', () => {
    const source = clipboardScene();
    const target = emptyClipboardScene();
    const json = copySceneSelectionToJson(source, {
      kind: 'mixed',
      primitiveIds: [CLIP_IDS.wallTop, CLIP_IDS.wallBottom],
      tokenIds: [CLIP_IDS.pc, CLIP_IDS.enemy],
    });
    const result = pasteSceneClipboard(target, json, { sameTable: false });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.scene.primitives).toHaveLength(2);
    expect(result.scene.tokens).toHaveLength(2);
    expect(result.strippedLinks).toBe(1);
    expect(result.scene.primitives[0].groupId).toBeDefined();
    expect(result.scene.primitives[0].groupId).toBe(
      result.scene.primitives[1].groupId,
    );
    expect(result.scene.tokens[0].memberId).toBeUndefined();
    expect(result.scene.tokens[0].characterId).toBeUndefined();
    expect(result.scene.tokens[0].manualVitals).toEqual({
      current: 5,
      max: 10,
    });
    expect(() => parseSceneValue(result.scene, new Set(), true)).not.toThrow();
  });
});

describe('pasteSceneClipboard: отказы разбора', () => {
  it('возвращает причину и не меняет сцену', () => {
    const scene = clipboardScene();
    const cases: Array<[unknown, string]> = [
      ['{oops', 'invalid-json'],
      [
        JSON.stringify({ kind: 'x', version: 1, primitives: [], tokens: [] }),
        'invalid-format',
      ],
      [
        JSON.stringify({
          kind: SCENE_CLIPBOARD_KIND,
          version: 9,
          primitives: [],
          tokens: [],
        }),
        'unsupported-version',
      ],
      [copySceneSelection(scene, null), 'empty'],
    ];
    for (const [input, reason] of cases) {
      const result = pasteSceneClipboard(scene, input, { sameTable: true });
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.reason).toBe(reason);
      expectSceneUnchanged(scene, result.scene);
    }
    // Битый примитив в payload (полигон из двух точек клэмп не чинит)
    // ловится strict-разбором копий.
    const malformed = {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: [
        {
          id: 'sp_0000000001',
          kind: 'polygon',
          role: 'floor',
          opacity: 1,
          points: [
            { x: 1, y: 1 },
            { x: 2, y: 2 },
          ],
        },
      ],
      tokens: [],
    };
    const rejected = pasteSceneClipboard(scene, malformed, { sameTable: true });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.reason).toBe('invalid-payload');
      expectSceneUnchanged(scene, rejected.scene);
    }
    // Чужой memberId в том же столе: формат неверный → invalid-payload.
    const badMember = {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: [],
      tokens: [
        {
          id: 'tk_0000000001',
          kind: 'pc',
          memberId: 'm_bad',
          characterId: 'char_x',
          label: 'Плохой',
          x: 1,
          y: 1,
          size: 1,
          visible: true,
          showHp: true,
        },
      ],
    };
    const badResult = pasteSceneClipboard(scene, badMember, {
      sameTable: true,
    });
    expect(badResult.ok).toBe(false);
    if (!badResult.ok) {
      expect(badResult.reason).toBe('invalid-payload');
      expectSceneUnchanged(scene, badResult.scene);
    }
  });
});

describe('буфер: размер и невалидные элементы', () => {
  it('слишком большой буфер отклоняется до клонирования', () => {
    const target = emptyClipboardScene();
    const tooManyPrimitives: SceneClipboardPayload = {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: fillerLabels(301, SMALL_GRID),
      tokens: [],
    };
    const primitivesResult = pasteSceneClipboard(target, tooManyPrimitives, {
      sameTable: true,
    });
    expect(primitivesResult).toMatchObject({
      ok: false,
      reason: 'limit-primitives',
      scene: target,
    });

    const tooManyTokens: SceneClipboardPayload = {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: [],
      tokens: fillerTokens(65, SMALL_GRID) as SceneToken[],
    };
    const tokensResult = pasteSceneClipboard(target, tooManyTokens, {
      sameTable: true,
    });
    expect(tokensResult).toMatchObject({
      ok: false,
      reason: 'limit-tokens',
      scene: target,
    });
  });

  it('невалидный элемент буфера — invalid-payload, сцена не меняется', () => {
    const target = emptyClipboardScene();
    const payload = {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: [],
      tokens: [
        {
          id: 'tk_0000000001',
          kind: 'dragon',
          label: 'Не токен',
          x: 1,
          y: 1,
          size: 1,
          visible: true,
          showHp: false,
        },
      ],
    };
    const result = pasteSceneClipboard(target, payload, { sameTable: true });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid-payload');
    expect(result.scene).toBe(target);
    // null/скаляр вместо объекта тоже не роняет вставку.
    const scalar = {
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: [null],
      tokens: [],
    };
    const scalarResult = pasteSceneClipboard(target, scalar, {
      sameTable: true,
    });
    expect(scalarResult).toMatchObject({
      ok: false,
      reason: 'invalid-payload',
      scene: target,
    });
  });
});
