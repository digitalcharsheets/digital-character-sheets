import { describe, expect, it } from 'vitest';

import {
  marqueeSelection,
  selectionBounds,
  selectionCount,
  togglePrimitiveInSelection,
  toggleTokenInSelection,
  tokenIdsOf,
  translateSelectionInGrid,
} from '@/lib/parties/scene-selection';
import type { SceneRecord } from '@/lib/parties/scene-types';

/**
 * ─── LANDMARK: SCENE SELECTION ────────────────────────────────────────────
 * Смешанное выделение фигур и токенов: рамка, Shift-клик, габариты и
 * групповой сдвиг с клэмпом по сетке. Чистые функции, без React.
 */

const scene = {
  v: 2,
  id: 'sc_TESTSCENE01',
  name: 'Test',
  grid: { cols: 24, rows: 16, unit: 'ft', cellSize: 5 },
  background: 'stone-dark',
  primitives: [
    {
      id: 'sp_AAAAAAAAAA',
      kind: 'rect',
      role: 'floor',
      x: 2,
      y: 2,
      w: 4,
      h: 3,
      opacity: 1,
    },
    {
      id: 'sp_BBBBBBBBBB',
      kind: 'rect',
      role: 'wall',
      x: 12,
      y: 8,
      w: 2,
      h: 2,
      opacity: 1,
    },
  ],
  tokens: [
    {
      id: 'tk_AAAAAAAAAA',
      kind: 'npc',
      label: 'Guard',
      x: 8,
      y: 3,
      size: 1,
      visible: true,
      showHp: true,
    },
  ],
  visibleToPlayers: false,
  initiative: { enabled: false, round: 1, turnTokenId: null, entries: [] },
  createdAt: '2026-05-01T00:00:00.000Z',
  updatedAt: '2026-05-01T00:00:00.000Z',
  rev: 1,
} as unknown as SceneRecord;

describe('рамка выделения', () => {
  it('собирает фигуры и токены в смешанное выделение', () => {
    const selection = marqueeSelection(scene, { x: 1, y: 1, w: 9, h: 5 });

    expect(selection).toEqual({
      kind: 'mixed',
      primitiveIds: ['sp_AAAAAAAAAA'],
      tokenIds: ['tk_AAAAAAAAAA'],
    });
    expect(selectionCount(selection)).toBe(2);
    expect(tokenIdsOf(selection)).toEqual(['tk_AAAAAAAAAA']);
  });

  it('возвращает одиночные виды для одного объекта и null для пустой рамки', () => {
    expect(marqueeSelection(scene, { x: 1, y: 1, w: 2, h: 2 })).toEqual({
      kind: 'primitive',
      ids: ['sp_AAAAAAAAAA'],
    });
    expect(marqueeSelection(scene, { x: 0, y: 0, w: 0.5, h: 0.5 })).toBeNull();
    expect(marqueeSelection(scene, { x: 7, y: 2, w: 2, h: 3 })).toEqual({
      kind: 'token',
      id: 'tk_AAAAAAAAAA',
    });
  });
});

describe('Shift-клик', () => {
  it('добавляет и убирает фигуру и токен, сохраняя другой вид', () => {
    let selection = togglePrimitiveInSelection(null, 'sp_AAAAAAAAAA');
    expect(selection).toEqual({ kind: 'primitive', ids: ['sp_AAAAAAAAAA'] });

    selection = toggleTokenInSelection(selection, 'tk_AAAAAAAAAA');
    expect(selection).toMatchObject({
      kind: 'mixed',
      primitiveIds: ['sp_AAAAAAAAAA'],
      tokenIds: ['tk_AAAAAAAAAA'],
    });

    selection = togglePrimitiveInSelection(selection, 'sp_AAAAAAAAAA');
    expect(selection).toEqual({ kind: 'token', id: 'tk_AAAAAAAAAA' });

    selection = toggleTokenInSelection(selection, 'tk_AAAAAAAAAA');
    expect(selection).toBeNull();
  });
});

describe('групповой сдвиг', () => {
  it('двигает фигуры и токены вместе и не выходит за сетку', () => {
    const selection = {
      kind: 'mixed' as const,
      primitiveIds: ['sp_AAAAAAAAAA'],
      tokenIds: ['tk_AAAAAAAAAA'],
    };
    expect(selectionBounds(scene, selection)).toEqual({
      x: 2,
      y: 2,
      w: 7,
      h: 3,
    });

    const moved = translateSelectionInGrid(scene, selection, 1, 0.5);
    const primitive = moved.primitives.find(
      (item) => item.id === 'sp_AAAAAAAAAA',
    );
    const token = moved.tokens.find((item) => item.id === 'tk_AAAAAAAAAA');
    expect(primitive).toMatchObject({ x: 3, y: 2.5 });
    expect(token).toMatchObject({ x: 9, y: 3.5 });

    const clamped = translateSelectionInGrid(scene, selection, 100, 100);
    expect(clamped.primitives[0]).toMatchObject({ x: 17, y: 13 });
    expect(clamped.tokens[0]).toMatchObject({ x: 23, y: 14 });
  });
});
