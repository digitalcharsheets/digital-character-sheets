import { describe, expect, it } from 'vitest';

import {
  addToken,
  copySceneSelection,
  copySceneSelectionToJson,
  duplicateTokens,
  groupPrimitives,
  groupTokens,
  pasteSceneClipboard,
  type SceneSelection,
} from '@/lib/scene';

import { testToken } from '@tests/support/curve-validation-shapes';
import { makeTestScene as scene } from '@tests/support/scene-fixtures';
import {
  acceptsScene,
  RECT_A,
  RECT_B,
  T1,
  T2,
  T3,
  T4,
  TOKEN_GROUP_RE,
  tokenByLabel,
  tokenGroupBaseScene,
} from '@tests/support/scene-token-group-fixtures';

/**
 * Перенос токен-групп (v10): дубликаты и буфер. Группы получают новые
 * `grp_…`, одиночки теряют группу, смешение с примитивами не возникает, а
 * ссылки/PC-конфликт/лимиты сохраняют прежние правила. Дубликат сцены и
 * шаблоны — в `scene-token-groups-templates.test.ts`.
 */

describe('duplicateTokens: ремап групп и снятие привязок', () => {
  it('копия полной группы получает новый grp_, оригинал не меняется', () => {
    const grouped = groupTokens(tokenGroupBaseScene(), [T1.id, T2.id])!;
    const sourceGroup = tokenByLabel(grouped, 'А').groupId!;
    const { scene: next, ids } = duplicateTokens(grouped, [T1.id, T2.id]);
    expect(ids).toHaveLength(2);
    const copies = next.tokens.filter((token) => ids.includes(token.id));
    const copyGroup = copies[0].groupId!;
    expect(copyGroup).toMatch(TOKEN_GROUP_RE);
    expect(copyGroup).not.toBe(sourceGroup);
    expect(copies[1].groupId).toBe(copyGroup);
    // Оригиналы и остальные токены не тронуты.
    expect(tokenByLabel(next, 'А').groupId).toBe(sourceGroup);
    expect(tokenByLabel(next, 'Б').groupId).toBe(sourceGroup);
    expect(tokenByLabel(next, 'В').groupId).toBeUndefined();
    expect(acceptsScene(next)).toBe(true);
  });

  it('копия одного участника группы — без группы; две группы — два новых id', () => {
    let grouped = groupTokens(tokenGroupBaseScene(), [T1.id, T2.id])!;
    grouped = groupTokens(grouped, [T3.id, T4.id])!;
    const single = duplicateTokens(grouped, [T1.id]);
    expect(tokenByLabel(single.scene, 'А').groupId).toBeDefined();
    expect(single.scene.tokens.at(-1)?.groupId).toBeUndefined();

    const { scene: next, ids } = duplicateTokens(grouped, [
      T1.id,
      T3.id,
      T4.id,
    ]);
    const copies = next.tokens.filter((token) => ids.includes(token.id));
    // Копия T1 одинока; копии T3/T4 делят новый grp_.
    expect(copies[0].groupId).toBeUndefined();
    expect(copies[1].groupId).toMatch(TOKEN_GROUP_RE);
    expect(copies[2].groupId).toBe(copies[1].groupId);
    expect(copies[1].groupId).not.toBe(tokenByLabel(grouped, 'В').groupId);
    expect(acceptsScene(next)).toBe(true);
  });

  it('копия связанного PC теряет лист/участника, но сохраняет группу', () => {
    const pc = testToken({
      id: 'tk_0000000001',
      kind: 'pc',
      x: 1,
      y: 1,
      label: 'Игрок',
      memberId: 'm_0000000001',
      characterId: 'char_1',
      showHp: true,
    });
    const npc = testToken({
      id: 'tk_0000000002',
      kind: 'npc',
      x: 3,
      y: 1,
      label: 'Союзник',
      characterId: 'char_2',
    });
    let next = addToken(addToken(scene(), pc), npc);
    next = groupTokens(next, [pc.id, npc.id])!;
    const { scene: duplicated, ids } = duplicateTokens(next, [pc.id, npc.id]);
    const copies = duplicated.tokens.filter((token) => ids.includes(token.id));
    expect(copies[0]).toMatchObject({
      kind: 'pc',
      showHp: true,
      label: 'Игрок',
    });
    expect(copies[0]).not.toHaveProperty('memberId');
    expect(copies[0]).not.toHaveProperty('characterId');
    expect(copies[1]).toMatchObject({ kind: 'npc', characterId: 'char_2' });
    expect(copies[0].groupId).toBeDefined();
    expect(copies[1].groupId).toBe(copies[0].groupId);
    expect(acceptsScene(duplicated)).toBe(true);
  });
});

describe('буфер: ремап групп токенов и примитивов', () => {
  it('вставка полной токен-группы даёт новую группу, один участник — без группы', () => {
    let source = groupPrimitives(tokenGroupBaseScene(), [
      RECT_A.id,
      RECT_B.id,
    ])!;
    source = groupTokens(source, [T1.id, T2.id])!;
    const sourceGroup = tokenByLabel(source, 'А').groupId!;

    const full = copySceneSelection(source, {
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T1.id, T2.id],
    });
    const pasted = pasteSceneClipboard(source, full);
    expect(pasted.ok).toBe(true);
    if (!pasted.ok) return;
    const copies = pasted.scene.tokens.filter((token) =>
      pasted.tokenIds.includes(token.id),
    );
    expect(copies).toHaveLength(2);
    expect(copies[0].groupId).toMatch(TOKEN_GROUP_RE);
    expect(copies[0].groupId).not.toBe(sourceGroup);
    expect(copies[1].groupId).toBe(copies[0].groupId);
    expect(acceptsScene(pasted.scene)).toBe(true);

    const single = copySceneSelection(source, { kind: 'token', id: T1.id });
    const singlePaste = pasteSceneClipboard(source, single);
    expect(singlePaste.ok).toBe(true);
    if (!singlePaste.ok) return;
    const singleCopy = singlePaste.scene.tokens.at(-1)!;
    expect(singleCopy.groupId).toBeUndefined();
    expect(acceptsScene(singlePaste.scene)).toBe(true);
  });

  it('смешанный буфер: примитивы и токены ремапятся раздельно, без смешения', () => {
    let source = groupPrimitives(tokenGroupBaseScene(), [
      RECT_A.id,
      RECT_B.id,
    ])!;
    source = groupTokens(source, [T1.id, T2.id])!;
    const selection: SceneSelection = {
      kind: 'mixed',
      primitiveIds: [RECT_A.id, RECT_B.id],
      tokenIds: [T1.id, T2.id],
    };
    const payload = copySceneSelection(source, selection);
    const pasted = pasteSceneClipboard(source, JSON.stringify(payload));
    expect(pasted.ok).toBe(true);
    if (!pasted.ok) return;
    const primitives = pasted.scene.primitives.filter((primitive) =>
      pasted.primitiveIds.includes(primitive.id),
    );
    const tokens = pasted.scene.tokens.filter((token) =>
      pasted.tokenIds.includes(token.id),
    );
    expect(primitives[0].groupId).toMatch(TOKEN_GROUP_RE);
    expect(primitives[1].groupId).toBe(primitives[0].groupId);
    expect(tokens[0].groupId).toMatch(TOKEN_GROUP_RE);
    expect(tokens[1].groupId).toBe(tokens[0].groupId);
    expect(tokens[0].groupId).not.toBe(primitives[0].groupId);
    expect(acceptsScene(pasted.scene)).toBe(true);
  });

  it('ссылки/PC-конфликт и лимиты работают как раньше; группа не мешает', () => {
    const member = testToken({
      id: 'tk_0000000001',
      kind: 'pc',
      x: 1,
      y: 1,
      label: 'Игрок',
      memberId: 'm_0000000001',
      characterId: 'char_1',
    });
    const ally = testToken({
      id: 'tk_0000000002',
      kind: 'npc',
      x: 3,
      y: 1,
      label: 'Союзник',
      characterId: 'char_2',
    });
    let source = addToken(addToken(scene(), member), ally);
    source = groupTokens(source, [member.id, ally.id])!;
    const payload = copySceneSelection(source, {
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [member.id, ally.id],
    });

    const otherTable = pasteSceneClipboard(source, payload, {
      sameTable: false,
    });
    expect(otherTable.ok).toBe(true);
    if (!otherTable.ok) return;
    expect(otherTable.strippedLinks).toBe(2);
    const otherCopies = otherTable.scene.tokens.slice(-2);
    for (const copy of otherCopies) {
      expect(copy).not.toHaveProperty('memberId');
      expect(copy).not.toHaveProperty('characterId');
    }
    expect(otherCopies[0].groupId).toBe(otherCopies[1].groupId);
    expect(acceptsScene(otherTable.scene)).toBe(true);

    // Тот же стол без конфликта: links сохраняются, группа тоже.
    const target = scene();
    const sameTable = pasteSceneClipboard(target, payload, { sameTable: true });
    expect(sameTable.ok).toBe(true);
    if (!sameTable.ok) return;
    expect(sameTable.strippedLinks).toBe(0);
    expect(sameTable.scene.tokens.slice(-2)[0]).toMatchObject({
      memberId: 'm_0000000001',
      characterId: 'char_1',
    });
    expect(sameTable.scene.tokens.slice(-2)[0].groupId).toBe(
      sameTable.scene.tokens.slice(-2)[1].groupId,
    );

    // PC-конфликт в целевом столе: ссылки снимаются, но группа остаётся.
    const conflict = pasteSceneClipboard(sameTable.scene, payload, {
      sameTable: true,
    });
    expect(conflict.ok).toBe(true);
    if (!conflict.ok) return;
    expect(conflict.strippedLinks).toBe(1);
    const conflictCopy = conflict.scene.tokens.slice(-2)[0];
    expect(conflictCopy).not.toHaveProperty('characterId');
    expect(conflictCopy.groupId).toBe(
      conflict.scene.tokens.slice(-2)[1].groupId,
    );
    expect(acceptsScene(conflict.scene)).toBe(true);
  });

  it('копия JSON хранит groupId токена; вставка в сцену с группами не сливает их', () => {
    let source = groupTokens(tokenGroupBaseScene(), [T1.id, T2.id])!;
    source = groupTokens(source, [T3.id, T4.id])!;
    const json = copySceneSelectionToJson(source, {
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T1.id, T2.id],
    });
    expect(json).toContain('"groupId"');
    const pasted = pasteSceneClipboard(source, json);
    expect(pasted.ok).toBe(true);
    if (!pasted.ok) return;
    const copies = pasted.scene.tokens.slice(-2);
    const oldGroups = new Set(
      source.tokens.map((token) => token.groupId).filter(Boolean),
    );
    expect(copies[0].groupId).toMatch(TOKEN_GROUP_RE);
    expect(copies[1].groupId).toBe(copies[0].groupId);
    expect(oldGroups.has(copies[0].groupId)).toBe(false);
    expect(acceptsScene(pasted.scene)).toBe(true);
  });

  it('лимит токенов проверяется до вставки: 64 + группа не влезает', () => {
    const tokens = Array.from({ length: 63 }, (_, index) =>
      testToken({
        id: `tk_${String(index).padStart(10, '0')}`,
        x: index % 20,
        y: Math.floor(index / 20),
        label: `Т${index}`,
      }),
    );
    let target = scene();
    for (const token of tokens) target = addToken(target, token);
    let source = addToken(addToken(scene(), T1), T2);
    source = groupTokens(source, [T1.id, T2.id])!;
    const payload = copySceneSelection(source, {
      kind: 'mixed',
      primitiveIds: [],
      tokenIds: [T1.id, T2.id],
    });
    const result = pasteSceneClipboard(target, payload);
    expect(result).toMatchObject({ ok: false, reason: 'limit-tokens' });
    if (!result.ok) expect(result.scene).toBe(target);
  });
});
