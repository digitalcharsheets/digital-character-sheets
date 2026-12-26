import { describe, expect, it } from 'vitest';

import {
  copySceneSelection,
  copySceneSelectionToJson,
  parseSceneClipboard,
  pasteSceneClipboard,
  SCENE_CLIPBOARD_KIND,
  SCENE_CLIPBOARD_VERSION,
  serializeSceneClipboard,
  type SceneSelection,
} from '@/lib/scene';
import {
  isSceneGroupId,
  isScenePrimitiveId,
  isSceneTokenId,
} from '@/lib/storage/shared';

import {
  ALL_PRIMITIVE_IDS,
  ALL_TOKEN_IDS,
  CLIP_IDS,
  clipboardScene,
  expectClipboardSceneValid,
} from '@tests/support/scene-clipboard-fixtures';

/**
 * Буфер сцены (G5.3): снимок выделения, JSON-формат и вставка в ту же сцену —
 * новые id, ремап плоских групп, сохранение/снятие ссылок по правилам,
 * целостность инициативы/порталов и атомарность. Ссылки между столами и
 * PC-конфликты — в `scene-clipboard-links.test.ts`; клэмп/лимиты — в
 * `scene-clipboard-limits.test.ts`.
 */

const ALL_IDS = ALL_PRIMITIVE_IDS;
const ALL_TOKENS = ALL_TOKEN_IDS;

describe('copySceneSelection', () => {
  it('копирует выделение в порядке z-слоя сцены и не делит объекты со сценой', () => {
    const scene = clipboardScene();
    const payload = copySceneSelection(scene, {
      kind: 'mixed',
      primitiveIds: [CLIP_IDS.crate, CLIP_IDS.floor, CLIP_IDS.wallTop],
      tokenIds: [CLIP_IDS.enemy, CLIP_IDS.pc],
    });
    expect(payload.kind).toBe(SCENE_CLIPBOARD_KIND);
    expect(payload.version).toBe(SCENE_CLIPBOARD_VERSION);
    expect(payload.primitives.map((p) => p.id)).toEqual([
      CLIP_IDS.floor,
      CLIP_IDS.wallTop,
      CLIP_IDS.crate,
    ]);
    expect(payload.tokens.map((t) => t.id)).toEqual([
      CLIP_IDS.pc,
      CLIP_IDS.enemy,
    ]);
    // Групповые поля — как в источнике; ремап делает вставка.
    expect(payload.primitives[1].groupId).toBe(CLIP_IDS.wallsGroup);
    (payload.primitives[0] as { x: number }).x = 99;
    (payload.tokens[0] as { label: string }).label = 'Изменён';
    expect(scene.primitives[0]).toMatchObject({ x: 1 });
    expect(scene.tokens[0].label).toBe('Герой');
  });

  it('поддерживает одиночный токен, только примитивы и пустое выделение', () => {
    const scene = clipboardScene();
    expect(
      copySceneSelection(scene, { kind: 'token', id: CLIP_IDS.pc }).tokens.map(
        (token) => token.id,
      ),
    ).toEqual([CLIP_IDS.pc]);
    expect(
      copySceneSelection(scene, { kind: 'primitive', ids: [CLIP_IDS.label] })
        .tokens,
    ).toEqual([]);
    const empty = copySceneSelection(scene, null);
    expect(empty.primitives).toEqual([]);
    expect(empty.tokens).toEqual([]);
    const unknown = copySceneSelection(scene, {
      kind: 'primitive',
      ids: ['sp_missing'],
    });
    expect(unknown.primitives).toEqual([]);
  });
});

describe('serializeSceneClipboard / parseSceneClipboard', () => {
  it('round-trip JSON-строки сохраняет payload', () => {
    const scene = clipboardScene();
    const payload = copySceneSelection(scene, {
      kind: 'mixed',
      primitiveIds: ALL_IDS,
      tokenIds: ALL_TOKENS,
    });
    const text = serializeSceneClipboard(payload);
    expect(JSON.parse(text)).toEqual({
      kind: SCENE_CLIPBOARD_KIND,
      version: SCENE_CLIPBOARD_VERSION,
      primitives: payload.primitives,
      tokens: payload.tokens,
    });
    expect(parseSceneClipboard(text)).toEqual({ ok: true, payload });
    expect(
      copySceneSelectionToJson(scene, { kind: 'token', id: CLIP_IDS.pc }),
    ).toBe(
      serializeSceneClipboard(
        copySceneSelection(scene, { kind: 'token', id: CLIP_IDS.pc }),
      ),
    );
  });

  it('отклоняет битый JSON, чужой формат и неизвестную версию', () => {
    const payload = copySceneSelection(clipboardScene(), {
      kind: 'token',
      id: CLIP_IDS.pc,
    });
    expect(parseSceneClipboard('{oops')).toEqual({
      ok: false,
      reason: 'invalid-json',
    });
    expect(parseSceneClipboard('   ')).toEqual({
      ok: false,
      reason: 'invalid-json',
    });
    expect(parseSceneClipboard('null')).toEqual({
      ok: false,
      reason: 'invalid-format',
    });
    expect(parseSceneClipboard('[]')).toEqual({
      ok: false,
      reason: 'invalid-format',
    });
    expect(
      parseSceneClipboard(JSON.stringify({ ...payload, kind: 'other' })),
    ).toEqual({ ok: false, reason: 'invalid-format' });
    expect(
      parseSceneClipboard(JSON.stringify({ ...payload, version: 3 })),
    ).toEqual({ ok: false, reason: 'unsupported-version' });
    expect(
      parseSceneClipboard(JSON.stringify({ ...payload, version: '1' })),
    ).toEqual({ ok: false, reason: 'invalid-format' });
    expect(
      parseSceneClipboard(JSON.stringify({ ...payload, primitives: 'no' })),
    ).toEqual({ ok: false, reason: 'invalid-format' });
    expect(
      parseSceneClipboard(JSON.stringify({ ...payload, tokens: null })),
    ).toEqual({ ok: false, reason: 'invalid-format' });
  });
});

describe('pasteSceneClipboard: та же сцена и тот же стол', () => {
  it('вставляет копии в конец, выдаёт новые id и ремапит плоские группы', () => {
    const scene = clipboardScene({
      initiative: {
        enabled: true,
        round: 3,
        turnTokenId: CLIP_IDS.pc,
        entries: [
          { tokenId: CLIP_IDS.pc, value: 15 },
          { tokenId: CLIP_IDS.enemy, value: 9 },
        ],
      },
    });
    const payload = copySceneSelection(scene, {
      kind: 'mixed',
      primitiveIds: ALL_IDS,
      tokenIds: ALL_TOKENS,
    });
    const result = pasteSceneClipboard(scene, payload, { sameTable: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.scene).not.toBe(scene);
    expect(result.scene.primitives).toHaveLength(12);
    expect(result.scene.tokens).toHaveLength(6);
    expect(result.scene.primitives.slice(0, 6)).toEqual(scene.primitives);
    expect(result.scene.tokens.slice(0, 3)).toEqual(scene.tokens);
    expect(result.primitiveIds).toHaveLength(6);
    expect(result.tokenIds).toHaveLength(3);

    const copies = result.scene.primitives.slice(6);
    const sourceIds = new Set(ALL_IDS);
    const copyIds = new Set(copies.map((p) => p.id));
    expect(copyIds.size).toBe(6);
    for (const copy of copies) {
      expect(sourceIds.has(copy.id)).toBe(false);
      expect(isScenePrimitiveId(copy.id)).toBe(true);
    }
    const copiedTokens = result.scene.tokens.slice(3);
    for (const token of copiedTokens) {
      expect(ALL_TOKENS.includes(token.id)).toBe(false);
      expect(isSceneTokenId(token.id)).toBe(true);
    }
    expect(result.tokenIds).toEqual(copiedTokens.map((token) => token.id));

    // Три стены — новая группа, отличная от исходной; исходная не тронута.
    const copyWalls = copies.filter((p) => p.groupId !== undefined);
    expect(copyWalls).toHaveLength(3);
    const newGroup = copyWalls[0].groupId;
    expect(newGroup).toBeDefined();
    expect(isSceneGroupId(newGroup)).toBe(true);
    expect(newGroup).not.toBe(CLIP_IDS.wallsGroup);
    expect(copyWalls.every((p) => p.groupId === newGroup)).toBe(true);
    expect(
      result.scene.primitives
        .slice(0, 6)
        .filter((p) => p.groupId === CLIP_IDS.wallsGroup),
    ).toHaveLength(3);
    expect(copies[0].groupId).toBeUndefined();
    expect(copies[4].groupId).toBeUndefined();

    // Вставка в ту же сцену: у PC-копии лист уже занят исходным токеном —
    // обе ссылки снимаются (один лист — один связанный PC); NPC не конфликтует.
    expect(result.strippedLinks).toBe(1);
    const copiedPc = copiedTokens[0];
    expect(copiedPc).toMatchObject({
      kind: 'pc',
      label: 'Герой',
      manualVitals: { current: 5, max: 10 },
    });
    expect(copiedPc.memberId).toBeUndefined();
    expect(copiedPc.characterId).toBeUndefined();
    expect(copiedTokens[1].characterId).toBe(CLIP_IDS.npcCharacter);
    expect(copiedTokens[2].characterId).toBeUndefined();
    // Копии — новые объекты, а не ссылки на исходные.
    expect(copiedPc).not.toBe(scene.tokens[0]);

    // Инициатива не копируется и не меняется; результат валиден strict-v9.
    expect(result.scene.initiative).toEqual(scene.initiative);
    expectClipboardSceneValid(result.scene);
    expect(result.scene.portals).toBeUndefined();
  });

  it('тот же стол и чистая целевая сцена: ссылки сохраняются', () => {
    const source = clipboardScene();
    const target = clipboardScene({ primitives: [], tokens: [] });
    const result = pasteSceneClipboard(
      target,
      copySceneSelection(source, {
        kind: 'mixed',
        primitiveIds: [CLIP_IDS.floor],
        tokenIds: [CLIP_IDS.pc, CLIP_IDS.npc, CLIP_IDS.enemy],
      }),
      { sameTable: true },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.strippedLinks).toBe(0);
    expect(result.scene.tokens[0]).toMatchObject({
      kind: 'pc',
      memberId: CLIP_IDS.pcMember,
      characterId: CLIP_IDS.pcCharacter,
      manualVitals: { current: 5, max: 10 },
    });
    expect(result.scene.tokens[1].characterId).toBe(CLIP_IDS.npcCharacter);
    expectClipboardSceneValid(result.scene);
  });

  it('не создаёт группу из одного/двух скопированных участников', () => {
    const scene = clipboardScene();
    const one: SceneSelection = {
      kind: 'primitive',
      ids: [CLIP_IDS.wallTop],
    };
    const two: SceneSelection = {
      kind: 'primitive',
      ids: [CLIP_IDS.wallTop, CLIP_IDS.wallBottom],
    };
    const single = pasteSceneClipboard(scene, copySceneSelection(scene, one), {
      sameTable: true,
    });
    expect(single.ok).toBe(true);
    if (!single.ok) return;
    const singleCopy =
      single.scene.primitives[single.scene.primitives.length - 1];
    expect(singleCopy.groupId).toBeUndefined();

    const pair = pasteSceneClipboard(scene, copySceneSelection(scene, two), {
      sameTable: true,
    });
    expect(pair.ok).toBe(true);
    if (!pair.ok) return;
    const pairCopies = pair.scene.primitives.slice(6);
    expect(pairCopies).toHaveLength(2);
    expect(pairCopies[0].groupId).toBeDefined();
    expect(pairCopies[0].groupId).toBe(pairCopies[1].groupId);
    expect(pairCopies[0].groupId).not.toBe(CLIP_IDS.wallsGroup);
    expectClipboardSceneValid(pair.scene);
  });

  it('не трогает инициативу и порталы целевой сцены', () => {
    const scene = clipboardScene({
      locationId: 'loc_0000000000',
      portals: [
        {
          id: 'po_0000000000',
          targetSceneId: 'sc_0000000000',
          x: 1,
          y: 1,
        },
      ],
      initiative: {
        enabled: false,
        round: 1,
        turnTokenId: null,
        entries: [{ tokenId: CLIP_IDS.enemy, value: 4 }],
      },
    });
    const payload = copySceneSelection(scene, {
      kind: 'token',
      id: CLIP_IDS.pc,
    });
    const result = pasteSceneClipboard(scene, payload, { sameTable: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.scene.portals).toEqual(scene.portals);
    expect(result.scene.initiative).toEqual(scene.initiative);
    expect(result.scene.locationId).toBe('loc_0000000000');
    expectClipboardSceneValid(result.scene);
  });
});

describe('legacy v1 clipboard → v12', () => {
  it('замкнутая стена v1 получает wallMode по эвристике', () => {
    const parsed = parseSceneClipboard(
      JSON.stringify({
        kind: SCENE_CLIPBOARD_KIND,
        version: 1,
        primitives: [
          {
            id: 'sp_0000000001',
            kind: 'rect',
            role: 'wall',
            opacity: 1,
            x: 1,
            y: 1,
            w: 10,
            h: 0.5,
          },
        ],
        tokens: [],
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.payload.version).toBe(SCENE_CLIPBOARD_VERSION);
    expect(parsed.payload.primitives[0]).toMatchObject({ wallMode: 'area' });
  });
});
