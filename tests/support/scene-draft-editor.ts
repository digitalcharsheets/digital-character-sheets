import { act } from '@testing-library/react';
import { expect } from 'vitest';

import { makeToken } from '@/lib/scene';

import {
  getServer,
  mockApi,
  PARTY,
  renderController as renderEditorController,
  SCENE_A_ID,
  storedDraft,
  TEST_SCENE_GRID,
  type renderController,
} from './scene-editor-harness';

/**
 * ─── LANDMARK: SCENE EDITOR DRAFT FIXTURES ────────────────────────────────
 * Общие данные тестов контроллера черновиков: ключ sessionStorage, сырые
 * черновики v5–v10 на базе серверной сцены A, фигуры и сохранение «Готово».
 * Вынесено, чтобы `scene-editor-controller-drafts.test.ts` оставался в
 * лимите 400 строк.
 */

export const DRAFT_KEY = `dcs:scene-draft:${PARTY}:${SCENE_A_ID}`;

/** Сырой черновик нужной версии на базе серверной сцены A (rev 1). */
export function draftV(
  version: number,
  overrides: Record<string, unknown> = {},
) {
  const { v: _v, texture: _texture, ...base } = getServer().scenes[SCENE_A_ID];
  return {
    ...base,
    v: version,
    // `texture` появился в v9 и обязателен в v9/v10; в v5–v8 его не было.
    ...(version >= 9 ? { texture: 'off' } : {}),
    ...overrides,
  };
}

export function storeDraft(draft: unknown): void {
  window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}

export function storeRaw(raw: string): void {
  window.sessionStorage.setItem(DRAFT_KEY, raw);
}

export const PLAIN_RECT = {
  id: 'sp_0000000001',
  kind: 'rect',
  role: 'floor',
  opacity: 1,
  x: 1,
  y: 1,
  w: 4,
  h: 4,
};

export const MATRIX_RECT = {
  ...PLAIN_RECT,
  x: 4,
  y: 4,
  w: 6,
  h: 3,
  matrix: [1, 0, 0, 1, 0.5, 0.5],
};

export async function saveFromEditor(
  result: Awaited<ReturnType<typeof renderController>>['result'],
) {
  act(() => {
    result.current.setEditorOpen(true);
  });
  await act(async () => {
    await result.current.backToGallery();
  });
}

/** Пара токенов одной группы для черновика v10 (и запрета groupId в v9). */
export function groupedDraftTokens(
  groupId = 'grp_AAAAAAAAAA',
): Array<Record<string, unknown>> {
  const token = (id: string, x: number, y: number, label: string) => ({
    ...makeToken(TEST_SCENE_GRID, { x, y }, { label, kind: 'enemy' as const }),
    id,
    groupId,
  });
  return [token('tk_AAAAAAAAAA', 2, 2, 'A'), token('tk_BBBBBBBBBB', 4, 4, 'B')];
}

/**
 * Непригодный черновик: серверная сцена не меняется, `dirty=false`, запись
 * сброшена, PATCH не уходит, тост — по исходу. Строка-аргумент — это сырой
 * битый JSON, всё остальное кладётся как черновик.
 */
export async function expectDroppedDraft(
  draft: unknown,
  toastKey: string,
  toastMock: (options: unknown) => void,
  expected: Record<string, unknown> = { id: SCENE_A_ID, name: 'A', rev: 1 },
) {
  if (typeof draft === 'string') storeRaw(draft);
  else storeDraft(draft);
  const { patchCalls } = mockApi();
  const { result } = await renderEditorController();

  expect(result.current.scene).toMatchObject(expected);
  expect(result.current.saveController.dirty).toBe(false);
  expect(storedDraft(SCENE_A_ID)).toBeNull();
  expect(toastMock).toHaveBeenCalledWith(
    expect.objectContaining({ title: toastKey }),
  );
  expect(patchCalls).toHaveLength(0);
}
