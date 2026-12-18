// @vitest-environment jsdom
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SCENE_ZOOM_MAX,
  SCENE_ZOOM_MIN,
} from '@/components/scene/scene-editor-types';
import {
  addPrimitive,
  addToken,
  makePolygon,
  makePolyline,
  makeRect,
  makeToken,
  primitiveBounds,
  type SceneRecord,
} from '@/lib/scene';

import {
  makeTestScene,
  mockApi,
  putScene,
  renderController,
  resetHarness,
  SCENE_A_ID,
  TEST_SCENE_GRID,
} from '@tests/support/scene-editor-harness';

const { toastMock, stableT } = vi.hoisted(() => ({
  toastMock: vi.fn(),
  stableT: (key: string) => key,
}));
const toastResult = { toast: toastMock, dismiss: vi.fn() };
const viewportFlags = { isSmallScreen: false, isTabletScreen: false };

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: stableT }),
}));
vi.mock('@/hooks/use-toast', () => ({
  useToast: () => toastResult,
}));
vi.mock('@/hooks/use-viewport-flags', () => ({
  useViewportFlags: () => viewportFlags,
}));

const RECT_ID = 'sp_AAAAAAAAAA';
const TOKEN_ID = 'tk_AAAAAAAAAA';

function mixedScene(): SceneRecord {
  const rect = {
    ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 4, y: 4 }, 'floor')!,
    id: RECT_ID,
  };
  const token = {
    ...makeToken(
      TEST_SCENE_GRID,
      { x: 8, y: 8 },
      { label: 'Mira', kind: 'pc' },
    ),
    id: TOKEN_ID,
  };
  return addToken(
    addPrimitive(makeTestScene({ id: SCENE_A_ID, name: 'A' }), rect),
    token,
  );
}

beforeEach(() => {
  resetHarness();
  toastMock.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('действия выделения из тулбара', () => {
  it('selectAll выбирает все фигуры и токены, invert — остаток, clear — снимает', async () => {
    putScene(mixedScene());
    mockApi();
    const { result } = await renderController();
    expect(result.current.canSelectAll).toBe(true);
    expect(result.current.canInvertSelection).toBe(true);

    act(() => result.current.selectAll());
    expect(result.current.selection).toEqual({
      kind: 'mixed',
      primitiveIds: [RECT_ID],
      tokenIds: [TOKEN_ID],
    });
    expect(result.current.canSelectAll).toBe(false);

    act(() =>
      result.current.setSelection({ kind: 'primitive', ids: [RECT_ID] }),
    );
    act(() => result.current.invertSelection());
    expect(result.current.selection).toEqual({ kind: 'token', id: TOKEN_ID });

    act(() => result.current.clearSelection());
    expect(result.current.selection).toBeNull();
  });

  it('на пустой сцене выбрать всё и инвертировать нельзя', async () => {
    putScene(makeTestScene({ id: SCENE_A_ID, name: 'A' }));
    mockApi();
    const { result } = await renderController();
    expect(result.current.canSelectAll).toBe(false);
    expect(result.current.canInvertSelection).toBe(false);
    act(() => result.current.selectAll());
    expect(result.current.selection).toBeNull();
  });
});

describe('опции новых объектов', () => {
  it('хранит размер/прозрачность метки и вид/размер токена до создания', async () => {
    putScene(mixedScene());
    mockApi();
    const { result } = await renderController();
    expect(result.current).toMatchObject({
      labelSize: 1,
      labelOpacity: 1,
      tokenKind: 'enemy',
      tokenSize: 1,
      curveClosed: true,
      knifeMode: 'split',
      knifeWindowSize: 1,
    });
    act(() => {
      result.current.setLabelSize(0.75);
      result.current.setLabelOpacity(0.5);
      result.current.setTokenKind('pc');
      result.current.setTokenSize(2);
      result.current.setCurveClosed(false);
      result.current.setKnifeMode('window');
      result.current.setKnifeWindowSize(3);
      result.current.setTool('label');
    });
    expect(result.current).toMatchObject({
      labelSize: 0.75,
      labelOpacity: 0.5,
      tokenKind: 'pc',
      tokenSize: 2,
      curveClosed: false,
      knifeMode: 'window',
      knifeWindowSize: 3,
      tool: 'label',
    });
    // Переключение инструмента не сбрасывает выбранные опции.
    act(() => result.current.setTool('token'));
    expect(result.current).toMatchObject({
      tokenKind: 'pc',
      tokenSize: 2,
      labelSize: 0.75,
      labelOpacity: 0.5,
      curveClosed: false,
      knifeMode: 'window',
      knifeWindowSize: 3,
    });
    act(() => result.current.setTool('curve'));
    expect(result.current.tool).toBe('curve');
  });
});

describe('камера', () => {
  it('resetView возвращает зум и панораму к дефолтному вписыванию', async () => {
    putScene(mixedScene());
    mockApi();
    const { result } = await renderController();
    act(() => result.current.zoomBy(1.25));
    expect(result.current.view.zoom).toBeCloseTo(1.25);
    act(() => result.current.applyView({ zoom: 2, panX: 40, panY: -20 }));
    expect(result.current.view).toMatchObject({ zoom: 2, panX: 40, panY: -20 });
    act(() => result.current.resetView());
    expect(result.current.view).toEqual({ zoom: 1, panX: 0, panY: 0 });
  });

  it('zoomTo выставляет пресет масштаба, центрирует карту и держит границы', async () => {
    putScene(mixedScene());
    mockApi();
    const { result } = await renderController();
    act(() => result.current.applyView({ zoom: 2, panX: 40, panY: -20 }));

    act(() => result.current.zoomTo(150));
    expect(result.current.view).toEqual({ zoom: 1.5, panX: 0, panY: 0 });
    act(() => result.current.zoomTo(25));
    expect(result.current.view).toEqual({ zoom: 0.25, panX: 0, panY: 0 });
    act(() => result.current.zoomTo(50));
    expect(result.current.view).toEqual({ zoom: 0.5, panX: 0, panY: 0 });
    act(() => result.current.zoomTo(200));
    expect(result.current.view).toEqual({ zoom: 2, panX: 0, panY: 0 });

    // Вне диапазона пресет поджимается к SCENE_ZOOM_MIN/MAX.
    act(() => result.current.zoomTo(1000));
    expect(result.current.view.zoom).toBe(SCENE_ZOOM_MAX);
    act(() => result.current.zoomTo(1));
    expect(result.current.view).toEqual({
      zoom: SCENE_ZOOM_MIN,
      panX: 0,
      panY: 0,
    });
  });
});

describe('булева операция с явной базой', () => {
  it('applyBoolean(subtract, baseId) вычитает из выбранной базы, а не из нижней', async () => {
    const first = {
      ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 6, y: 6 }, 'floor')!,
      id: RECT_ID,
    };
    const base = {
      ...makeRect(TEST_SCENE_GRID, { x: 4, y: 2 }, { x: 8, y: 6 }, 'water')!,
      id: 'sp_BBBBBBBBBB',
    };
    const scene = addPrimitive(
      addPrimitive(makeTestScene({ id: SCENE_A_ID, name: 'A' }), first),
      base,
    );
    putScene(scene);
    mockApi();
    const { result } = await renderController();
    act(() =>
      result.current.setSelection({
        kind: 'primitive',
        ids: [RECT_ID, base.id],
      }),
    );
    act(() => result.current.applyBoolean('subtract', base.id));
    const primitives = result.current.scene!.primitives;
    expect(primitives).toHaveLength(1);
    // База — правый прямоугольник: после вычитания левого остаётся x 6…8.
    expect(primitives[0]).toMatchObject({ kind: 'polygon', role: 'water' });
    expect(primitiveBounds(primitives[0])).toEqual({
      x: 6,
      y: 2,
      w: 2,
      h: 4,
    });
    expect(result.current.selection).toEqual({
      kind: 'primitive',
      ids: [primitives[0].id],
    });
  });
});

describe('тосты отказа точного CSG', () => {
  const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

  /** Детерминированный валидный id `sp_` + 10 символов Crockford base32. */
  function crockfordId(index: number): string {
    let value = index;
    let tail = '';
    for (let position = 0; position < 10; position += 1) {
      tail = CROCKFORD[value % 32] + tail;
      value = Math.floor(value / 32);
    }
    return `sp_${tail}`;
  }

  it('невалидные операнды: тост «нечего объединять», сцена и выделение целы', async () => {
    const base = {
      ...makeRect(TEST_SCENE_GRID, { x: 2, y: 2 }, { x: 6, y: 6 }, 'floor')!,
      id: crockfordId(1),
    };
    const line = {
      ...makePolyline(
        [
          { x: 1, y: 1 },
          { x: 5, y: 5 },
        ],
        'wall',
      ),
      id: crockfordId(2),
    };
    putScene(makeTestScene({ primitives: [base, line] }));
    mockApi();
    const { result } = await renderController();
    const before = result.current.scene!.primitives.map(
      (primitive) => primitive.id,
    );
    const picked = { kind: 'primitive' as const, ids: [base.id, line.id] };
    act(() => result.current.setSelection(picked));

    act(() => result.current.applyBoolean('merge'));

    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'scenes.booleanFailed',
    });
    expect(
      result.current.scene!.primitives.map((primitive) => primitive.id),
    ).toEqual(before);
    expect(result.current.selection).toEqual(picked);
  });

  it('лимит примитивов: тост о слишком сложном результате, сцена не меняется', async () => {
    // 298 подписей + база + гребёнка = ровно 300 примитивов. Гребёнка режет
    // прямоугольник на три части, а места в сцене остаётся всего на две:
    // маппинг обязан вернуть `limit`, а не проредить или уронить фигуры.
    const labels = Array.from({ length: 298 }, (_, index) => ({
      id: crockfordId(index + 10),
      kind: 'label' as const,
      x: 0.5,
      y: 0.5,
      text: 'L',
      opacity: 1,
    }));
    const base = {
      ...makeRect(TEST_SCENE_GRID, { x: 4, y: 4 }, { x: 16, y: 12 }, 'floor')!,
      id: crockfordId(2),
    };
    const comb = {
      ...makePolygon(
        [
          { x: 8, y: 2 },
          { x: 9, y: 2 },
          { x: 9, y: 6 },
          { x: 11, y: 6 },
          { x: 11, y: 2 },
          { x: 12, y: 2 },
          { x: 12, y: 14 },
          { x: 11, y: 14 },
          { x: 11, y: 10 },
          { x: 9, y: 10 },
          { x: 9, y: 14 },
          { x: 8, y: 14 },
        ],
        'wall',
      ),
      id: crockfordId(3),
    };
    putScene(makeTestScene({ primitives: [...labels, base, comb] }));
    mockApi();
    const { result } = await renderController();
    expect(result.current.scene!.primitives).toHaveLength(300);
    const picked = { kind: 'primitive' as const, ids: [base.id, comb.id] };
    act(() => result.current.setSelection(picked));

    act(() => result.current.applyBoolean('subtract', base.id));

    expect(toastMock).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'scenes.booleanFailedLimit',
    });
    expect(result.current.scene!.primitives).toHaveLength(300);
    expect(result.current.scene!.primitives[0].id).toBe(labels[0].id);
    expect(result.current.selection).toEqual(picked);
  });
});
