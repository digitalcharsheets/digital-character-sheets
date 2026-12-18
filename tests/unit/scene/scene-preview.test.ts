// @vitest-environment jsdom
import { createElement, type ComponentType, type ReactNode } from 'react';

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SceneCard } from '@/components/parties/scene-card';
import { ScenePreview } from '@/components/parties/scene-preview';
import { SceneMemberColorsProvider } from '@/components/scene/scene-member-colors';
import type { DisplaySceneView } from '@/lib/parties/shared';
import {
  addToken,
  makeToken,
  toRenderModelFromDisplayScene,
  toRenderModelFromRecord,
  type SceneRecord,
  type SceneRenderModel,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

/**
 * ─── LANDMARK: SCENE PREVIEW TESTS ────────────────────────────────────────
 * Превью — граница ролей: мастер получает запись сцены и модель редактора
 * (`toRenderModelFromRecord` + цвета участников из контекста), игрок —
 * allowlist-вид с готовой презентацией (`toRenderModelFromDisplayScene`).
 * `SceneSvg` подменён: тест проверяет именно модель, которую ему отдали.
 */

const { captured, capturedFits, fetchPreviewMock, stableT } = vi.hoisted(
  () => ({
    captured: [] as SceneRenderModel[],
    capturedFits: [] as Array<string | undefined>,
    fetchPreviewMock: vi.fn(),
    stableT: (key: string) => key,
  }),
);

vi.mock('@/components/scene/scene-client', () => ({
  fetchScenePreview: fetchPreviewMock,
}));

vi.mock('@/components/scene/scene-svg', async () => {
  const { createElement: h } = await import('react');
  return {
    SceneSvg: ({ scene, fit }: { scene: SceneRenderModel; fit?: string }) => {
      captured.push(scene);
      capturedFits.push(fit);
      return h('div', { 'data-testid': 'scene-svg-mock' });
    },
  };
});

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ language: 'en', t: stableT }),
}));

const PARTY = 'p_AAAAAAAAAA';
const SCENE_ID = 'sc_AAAAAAAAAA';
const GM_COLORS = { m_1: '#0B7285' };

const PC_TOKEN = {
  ...makeToken(
    TEST_SCENE_GRID,
    { x: 2, y: 2 },
    { label: 'Mira Voss', kind: 'pc', memberId: 'm_1', showHp: true },
  ),
  visible: false,
  manualVitals: { current: 5, max: 10 },
};
const ENEMY_TOKEN = makeToken(
  TEST_SCENE_GRID,
  { x: 8, y: 4 },
  { label: 'Harpy', kind: 'enemy' },
);

function gmRecord(): SceneRecord {
  return addToken(
    addToken(makeTestScene({ id: SCENE_ID, name: 'Bridge' }), PC_TOKEN),
    ENEMY_TOKEN,
  );
}

const PLAYER_VIEW = {
  id: SCENE_ID,
  name: 'Bridge',
  grid: TEST_SCENE_GRID,
  background: 'stone-dark',
  texture: 'off',
  primitives: [],
  rev: 3,
  tokens: [
    {
      id: 'tk_pc',
      kind: 'pc',
      memberId: 'm_1',
      color: '#C92A2A',
      label: 'Mira Voss',
      x: 2,
      y: 2,
      size: 1,
      showHp: true,
      vitals: [
        {
          id: 'hp',
          labelKey: 'display.vitalsHp',
          value: '5/10',
          isHealth: true,
        },
      ],
    },
  ],
} as unknown as DisplaySceneView;

/** Немедленный IntersectionObserver: превью «в кадре» сразу. */
class ImmediateIntersectionObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element) {
    this.callback(
      [{ isIntersecting: true, target } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
  unobserve() {}
  disconnect() {}
}

/**
 * Провайдер объявляет `children` обязательным пропом, поэтому напрямую
 * `createElement` с детьми-аргументом не типизируется. В тесте приводим его
 * к компоненту без `children` в пропсах: React всё равно передаст детей
 * третьим аргументом, а линтер не потребует `children` в объекте пропсов.
 */
const MemberColorsProvider = SceneMemberColorsProvider as ComponentType<{
  memberColors: Readonly<Record<string, string>>;
}>;

function withColors(
  colors: Record<string, string> | undefined,
  child: ReactNode,
): ReactNode {
  if (colors === undefined) return child;
  return createElement(MemberColorsProvider, { memberColors: colors }, child);
}

function previewElement({
  audience = 'gm',
  rev = 3,
  hideTokens = false,
}: {
  audience?: 'gm' | 'player';
  rev?: number | string;
  hideTokens?: boolean;
} = {}) {
  return createElement(ScenePreview, {
    partyId: PARTY,
    sceneId: SCENE_ID,
    rev,
    audience,
    hideTokens,
  });
}

beforeEach(() => {
  captured.length = 0;
  capturedFits.length = 0;
  fetchPreviewMock.mockReset();
  vi.stubGlobal('IntersectionObserver', ImmediateIntersectionObserver);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ScenePreview: GM-путь через запись сцены', () => {
  it('рисует модель toRenderModelFromRecord с цветами участников и скрытым токеном', async () => {
    fetchPreviewMock.mockResolvedValue(gmRecord());
    render(withColors(GM_COLORS, previewElement({ audience: 'gm' })));

    await waitFor(() => expect(captured).toHaveLength(1));
    expect(fetchPreviewMock).toHaveBeenCalledWith(PARTY, SCENE_ID, 'gm');
    // GM-превью (карточка/обзор/карта локации) всегда на авто-кадре.
    expect(capturedFits).toEqual(['content']);
    const model = captured[0];
    expect(model).toEqual(toRenderModelFromRecord(gmRecord(), GM_COLORS));
    // Скрытый токен не выброшен (в отличие от allowlist-вида) и сохраняет
    // visible=false — по нему renderer рисует маркер скрытости.
    expect(model.tokens).toHaveLength(2);
    const pc = model.tokens.find((token) => token.id === PC_TOKEN.id)!;
    expect(pc.visible).toBe(false);
    expect(pc.showHp).toBe(true);
    expect(pc.presentation.color).toBe('#0B7285');
    expect(pc.label).toBe('Mira Voss');
    // Ручные виталии считает toRenderModelFromRecord (как в редакторе/ТВ):
    // GM-превью получает HP-кольцо без отдельного проброса.
    expect(pc.presentation.hp).toEqual({ ratio: 0.5, tone: 'mid' });
    // Цвет из memberColors, а не avatarColor(memberId): старый display-путь
    // давал бы другой цвет.
    expect(model).not.toEqual(
      toRenderModelFromDisplayScene({
        ...PLAYER_VIEW,
        tokens: [{ ...PLAYER_VIEW.tokens[0], id: PC_TOKEN.id }],
      }),
    );
  });

  it('без провайдера не падает и берёт детерминированный цвет личности', async () => {
    fetchPreviewMock.mockResolvedValue(gmRecord());
    render(previewElement({ audience: 'gm' }));

    await waitFor(() => expect(captured).toHaveLength(1));
    const model = captured[0];
    expect(model).toEqual(toRenderModelFromRecord(gmRecord()));
    const pc = model.tokens.find((token) => token.id === PC_TOKEN.id)!;
    expect(pc.presentation.color).not.toBe('#0B7285');
    expect(pc.visible).toBe(false);
  });

  it('смена цветов участников пересобирает модель без повторного запроса', async () => {
    fetchPreviewMock.mockResolvedValue(gmRecord());
    const { rerender } = render(
      withColors({ m_1: '#111111' }, previewElement({ audience: 'gm' })),
    );
    await waitFor(() => expect(captured).toHaveLength(1));
    expect(captured[0].tokens[0].presentation.color).toBe('#111111');

    rerender(
      withColors({ m_1: '#222222' }, previewElement({ audience: 'gm' })),
    );
    await waitFor(() => expect(captured).toHaveLength(2));
    expect(captured[1].tokens[0].presentation.color).toBe('#222222');
    expect(fetchPreviewMock).toHaveBeenCalledTimes(1);
  });

  it('hideTokens убирает токены из модели, оставляя геометрию', async () => {
    const record = gmRecord();
    fetchPreviewMock.mockResolvedValue(record);
    render(withColors(GM_COLORS, previewElement({ audience: 'gm' })));

    cleanup();
    captured.length = 0;
    render(
      withColors(
        GM_COLORS,
        previewElement({ audience: 'gm', hideTokens: true }),
      ),
    );
    await waitFor(() => expect(captured).toHaveLength(1));
    expect(captured[0].tokens).toEqual([]);
    expect(captured[0].primitives).toEqual(record.primitives);
    // Карта локации (hideTokens): кадр всё равно по контенту — по статике.
    expect(capturedFits).toEqual(['content']);
  });
});

describe('ScenePreview: player-путь через allowlist', () => {
  it('игрок получает цвет и HP из allowlist-вида, GM-цвета контекста игнорируются', async () => {
    fetchPreviewMock.mockResolvedValue(PLAYER_VIEW);
    // Провайдер с GM-цветами намеренно вокруг player-превью: он не должен
    // влиять на презентацию игрока.
    render(
      withColors(GM_COLORS, previewElement({ audience: 'player', rev: 't1' })),
    );

    await waitFor(() => expect(captured).toHaveLength(1));
    expect(fetchPreviewMock).toHaveBeenCalledWith(PARTY, SCENE_ID, 'player');
    expect(capturedFits).toEqual(['content']);
    const model = captured[0];
    expect(model).toEqual(toRenderModelFromDisplayScene(PLAYER_VIEW));
    const token = model.tokens[0];
    expect(token.presentation.color).toBe('#C92A2A');
    expect(token.presentation.color).not.toBe('#0B7285');
    expect(token.presentation.hp).toEqual({ ratio: 0.5, tone: 'mid' });
    expect(token.visible).toBe(true);
  });

  it('без провайдера player-путь работает так же', async () => {
    fetchPreviewMock.mockResolvedValue(PLAYER_VIEW);
    render(previewElement({ audience: 'player', rev: 't1' }));
    await waitFor(() => expect(captured).toHaveLength(1));
    expect(captured[0].tokens[0].presentation.color).toBe('#C92A2A');
  });
});

describe('ScenePreview: ключ обновления', () => {
  it('у игрока смена updatedAt через SceneCard перезапрашивает превью', async () => {
    fetchPreviewMock.mockResolvedValue(PLAYER_VIEW);
    const baseScene = {
      id: SCENE_ID,
      name: 'Bridge',
      grid: TEST_SCENE_GRID,
      background: 'stone-dark' as const,
      primitiveCount: 1,
      tokenCount: 1,
      updatedAt: '2026-01-02T00:00:00.000Z',
    };
    const card = (updatedAt: string) =>
      createElement(SceneCard, {
        partyId: PARTY,
        scene: { ...baseScene, updatedAt },
        active: false,
        readOnly: true,
        audience: 'player',
        onOpen: () => undefined,
      });

    const { rerender } = render(card('2026-01-02T00:00:00.000Z'));
    await waitFor(() => expect(fetchPreviewMock).toHaveBeenCalledTimes(1));
    expect(fetchPreviewMock).toHaveBeenLastCalledWith(
      PARTY,
      SCENE_ID,
      'player',
    );

    rerender(card('2026-01-03T12:00:00.000Z'));
    await waitFor(() => expect(fetchPreviewMock).toHaveBeenCalledTimes(2));
    expect(fetchPreviewMock).toHaveBeenLastCalledWith(
      PARTY,
      SCENE_ID,
      'player',
    );
  });

  it('у мастера смена rev перезапрашивает превью, а updatedAt не ключ', async () => {
    fetchPreviewMock.mockResolvedValue(gmRecord());
    const baseScene = {
      id: SCENE_ID,
      name: 'Bridge',
      grid: TEST_SCENE_GRID,
      background: 'stone-dark' as const,
      primitiveCount: 0,
      tokenCount: 0,
      updatedAt: '2026-01-02T00:00:00.000Z',
    };
    const card = (rev: number, updatedAt: string) =>
      createElement(SceneCard, {
        partyId: PARTY,
        scene: { ...baseScene, rev, updatedAt },
        active: false,
        readOnly: false,
        audience: 'gm',
        onOpen: () => undefined,
      });

    const { rerender } = render(card(2, '2026-01-02T00:00:00.000Z'));
    await waitFor(() => expect(fetchPreviewMock).toHaveBeenCalledTimes(1));
    // У мастера есть rev — он и остаётся ключом (updatedAt его не заменяет).
    rerender(card(2, '2026-01-09T00:00:00.000Z'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchPreviewMock).toHaveBeenCalledTimes(1);

    rerender(card(3, '2026-01-09T00:00:00.000Z'));
    await waitFor(() => expect(fetchPreviewMock).toHaveBeenCalledTimes(2));
  });
});

describe('ScenePreview: состояния', () => {
  it('ошибка запроса показывает failed, а не скелетон навсегда', async () => {
    fetchPreviewMock.mockRejectedValue(new Error('network'));
    render(previewElement({ audience: 'gm' }));
    await waitFor(() =>
      expect(screen.getByTestId('scene-preview')).toHaveAttribute(
        'data-preview-state',
        'failed',
      ),
    );
  });
});
