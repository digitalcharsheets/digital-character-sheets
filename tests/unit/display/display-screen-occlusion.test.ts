// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DisplayScreen } from '@/components/display/display-screen';
import { OCCLUSION_STORAGE_KEY } from '@/components/scene/use-occlusion-mode';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';
import type { DisplayPayload } from '@/lib/parties/shared';

import { withChildren } from '@tests/support/sdk-dom';

/**
 * ─── LANDMARK: DISPLAY SCREEN OCCLUSION ───────────────────────────────────
 * ТВ читает локальный режим перекрытий, ставит `data-occlusion-mode` на
 * корень и передаёт режим в DioramaSvg/SceneSvg. Текущий ход — единственный
 * источник фокуса на ТВ: в tactical он уходит в диораму как `focusTokenIds`
 * (аура вокруг токена), в cinematic не передаётся. Переключатель есть только
 * на ТВ-ширине; на планшете остаётся плоская карта и тактический режим.
 */

const captured = vi.hoisted(() => ({
  diorama: null as {
    occlusionMode?: string;
    focusTokenIds?: readonly string[];
    turnTokenId?: string | null;
    fit?: string;
    fitAspect?: number;
  } | null,
  flat: null as {
    occlusionMode?: string;
    view?: string;
    focusTokenIds?: readonly string[];
    turnTokenId?: string | null;
    fit?: string;
    fitAspect?: number;
  } | null,
}));

vi.mock('next/link', async () => {
  const { LinkMock } = await import('@tests/support/next-link');
  return { default: LinkMock };
});

vi.mock('@/components/scene/diorama-svg', async () => {
  const { createElement: h } = await import('react');
  return {
    DioramaSvg: (props: {
      occlusionMode?: string;
      focusTokenIds?: readonly string[];
      turnTokenId?: string | null;
      fit?: string;
      fitAspect?: number;
    }) => {
      captured.diorama = {
        occlusionMode: props.occlusionMode,
        focusTokenIds: props.focusTokenIds,
        turnTokenId: props.turnTokenId,
        fit: props.fit,
        fitAspect: props.fitAspect,
      };
      return h('div', {
        'data-testid': 'diorama-svg-mock',
        'data-occlusion-mode': props.occlusionMode ?? '',
      });
    },
  };
});

vi.mock('@/components/scene/scene-svg', async () => {
  const { createElement: h } = await import('react');
  return {
    SceneSvg: (props: {
      occlusionMode?: string;
      view?: string;
      focusTokenIds?: readonly string[];
      turnTokenId?: string | null;
      fit?: string;
      fitAspect?: number;
    }) => {
      captured.flat = {
        occlusionMode: props.occlusionMode,
        view: props.view,
        focusTokenIds: props.focusTokenIds,
        turnTokenId: props.turnTokenId,
        fit: props.fit,
        fitAspect: props.fitAspect,
      };
      return h('div', {
        'data-testid': 'scene-svg-mock',
        'data-occlusion-mode': props.occlusionMode ?? '',
        'data-view': props.view ?? 'flat',
      });
    },
  };
});

vi.mock('@/components/display/display-panels', async () => {
  const { createElement: h } = await import('react');
  return {
    DisplayPartyPanel: () => h('div', { 'data-testid': 'party-panel' }),
    DisplayStagePanel: () => h('div', { 'data-testid': 'stage-panel' }),
    DisplayInitiativeStrip: () =>
      h('div', { 'data-testid': 'initiative-strip' }),
  };
});

vi.mock('@/lib/screen-wake-lock', () => ({
  wakeLockController: {
    hold: () => () => undefined,
    sync: () => undefined,
  },
}));

vi.mock('@/games/plugin-manifests', () => ({
  getPluginManifest: () => null,
}));

vi.mock('@/games/plugin-api', () => ({
  pluginEditionLabel: () => '',
}));

vi.mock('@/games/favicons', () => ({
  getGameMark: () => '/test-mark.svg',
}));

const PAYLOAD: DisplayPayload = {
  party: { name: 'Test table', systemId: 'test-system', lastSessionAt: null },
  scene: {
    id: 'sc_TV00000001',
    name: 'Bridge',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: 'off',
    primitives: [],
    rev: 1,
    tokens: [
      {
        id: 'tk_tv',
        kind: 'enemy',
        label: 'Harpy',
        x: 4,
        y: 4,
        size: 1,
        showHp: false,
      },
    ],
  },
  partyCards: [],
  initiative: {
    round: 2,
    turnTokenId: 'tk_tv',
    entries: [{ tokenId: 'tk_tv', value: 12 }],
  },
  view: null,
};

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    value: width,
    writable: true,
    configurable: true,
  });
}

function screenElement(payload: DisplayPayload = PAYLOAD) {
  return createElement(
    LanguageProvider,
    withChildren(
      {
        initialLanguage: 'en' as const,
        initialMessages: enTranslations,
      },
      createElement(DisplayScreen, {
        token: 'ABCD-EFGH-JKMN-PQRS',
        initialPayload: payload,
      }),
    ),
  );
}

function renderScreen(payload: DisplayPayload = PAYLOAD) {
  return render(screenElement(payload));
}

beforeEach(() => {
  setWidth(1920);
  window.localStorage.clear();
  captured.diorama = null;
  captured.flat = null;
  // Опрос ТВ не должен доходить до сети: висим в ожидании до размонтирования.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise(() => undefined)),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.documentElement.removeAttribute('class');
});

describe('DisplayScreen: режим перекрытий на ТВ', () => {
  it('по умолчанию tactical: data-атрибут и пропсы диорамы', () => {
    renderScreen();
    expect(
      screen.getByTestId('display-screen').getAttribute('data-occlusion-mode'),
    ).toBe('tactical');
    expect(
      screen
        .getByTestId('display-occlusion-toggle')
        .getAttribute('aria-pressed'),
    ).toBe('false');
    expect(captured.diorama?.occlusionMode).toBe('tactical');
    // Текущий ход — единственный фокус на ТВ: в tactical он уходит в диораму.
    expect(captured.diorama?.turnTokenId).toBe('tk_tv');
    expect(captured.diorama?.focusTokenIds).toEqual(['tk_tv']);
  });

  it('все три вида ТВ получают авто-кадр с вписыванием в 4:3', () => {
    renderScreen();
    expect(captured.diorama?.fit).toBe('content');
    expect(captured.diorama?.fitAspect).toBeCloseTo(4 / 3, 5);

    fireEvent.click(screen.getByTestId('display-view-flat'));
    expect(captured.flat?.fit).toBe('content');
    expect(captured.flat?.fitAspect).toBeCloseTo(4 / 3, 5);

    fireEvent.click(screen.getByTestId('display-view-skew'));
    expect(captured.flat?.fit).toBe('content');
    expect(captured.flat?.fitAspect).toBeCloseTo(4 / 3, 5);
  });

  it('переключатель меняет режим на корне, в диораме и в flat/skew', () => {
    renderScreen();
    fireEvent.click(screen.getByTestId('display-occlusion-toggle'));

    expect(
      screen.getByTestId('display-screen').getAttribute('data-occlusion-mode'),
    ).toBe('cinematic');
    expect(
      screen
        .getByTestId('display-occlusion-toggle')
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(captured.diorama?.occlusionMode).toBe('cinematic');
    // Cinematic на ТВ без фокуса: стены остаются целыми.
    expect(captured.diorama?.focusTokenIds).toEqual([]);
    expect(window.localStorage.getItem(OCCLUSION_STORAGE_KEY)).toBe(
      'cinematic',
    );

    fireEvent.click(screen.getByTestId('display-view-flat'));
    expect(captured.flat?.view).toBe('flat');
    expect(captured.flat?.occlusionMode).toBe('cinematic');
    // Flat/skew фокус не получают: на ТВ нет hover/выделения.
    expect(captured.flat?.focusTokenIds).toBeUndefined();
    expect(captured.flat?.turnTokenId).toBe('tk_tv');

    fireEvent.click(screen.getByTestId('display-view-skew'));
    expect(captured.flat?.view).toBe('skew');
    expect(captured.flat?.occlusionMode).toBe('cinematic');
    expect(captured.flat?.focusTokenIds).toBeUndefined();

    fireEvent.click(screen.getByTestId('display-occlusion-toggle'));
    expect(
      screen.getByTestId('display-screen').getAttribute('data-occlusion-mode'),
    ).toBe('tactical');
    expect(captured.flat?.occlusionMode).toBe('tactical');

    // Возврат в диораму: текущий ход снова становится фокусом.
    fireEvent.click(screen.getByTestId('display-view-diorama'));
    expect(captured.diorama?.occlusionMode).toBe('tactical');
    expect(captured.diorama?.focusTokenIds).toEqual(['tk_tv']);
  });

  it('сохранённый cinematic применяется после монтирования', () => {
    window.localStorage.setItem(OCCLUSION_STORAGE_KEY, 'cinematic');
    renderScreen();
    expect(
      screen.getByTestId('display-screen').getAttribute('data-occlusion-mode'),
    ).toBe('cinematic');
    expect(
      screen
        .getByTestId('display-occlusion-toggle')
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(captured, 'диорама получила режим').toMatchObject({
      diorama: { occlusionMode: 'cinematic' },
    });
    expect(captured.diorama?.focusTokenIds).toEqual([]);
  });

  it('без текущего хода фокус пуст: аура не включается', () => {
    renderScreen({ ...PAYLOAD, initiative: null });
    expect(captured.diorama?.occlusionMode).toBe('tactical');
    expect(captured.diorama?.turnTokenId).toBeNull();
    expect(captured.diorama?.focusTokenIds).toEqual([]);
  });

  it('focusTokenIds мемоизирован: повторный рендер не ломает React.memo диорамы', () => {
    const view = renderScreen();
    const first = captured.diorama?.focusTokenIds;
    expect(first).toEqual(['tk_tv']);
    // Тот же массив на повторном рендере (опрос/пульс), иначе memo диорамы
    // пересобирал бы проекцию на каждом тике.
    view.rerender(screenElement());
    expect(captured.diorama?.focusTokenIds).toBe(first);
    // Смена режима снимает фокус, возврат tactical — снова отдаёт ход.
    fireEvent.click(screen.getByTestId('display-occlusion-toggle'));
    expect(captured.diorama?.focusTokenIds).toEqual([]);
    fireEvent.click(screen.getByTestId('display-occlusion-toggle'));
    expect(captured.diorama?.focusTokenIds).toEqual(['tk_tv']);
  });
});

describe('DisplayScreen: планшет без переключателя', () => {
  it('на узком экране нет кнопки режима, карта плоская и тактическая', () => {
    setWidth(810);
    renderScreen();
    expect(screen.queryByTestId('display-occlusion-toggle')).toBeNull();
    expect(screen.queryByTestId('display-view-group')).toBeNull();
    expect(
      screen.getByTestId('display-screen').getAttribute('data-occlusion-mode'),
    ).toBe('tactical');
    expect(captured.flat?.view).toBe('flat');
    expect(captured.flat?.occlusionMode).toBe('tactical');
    // На планшете диорамы нет, фокус в flat не передаётся.
    expect(captured.flat?.focusTokenIds).toBeUndefined();
  });
});
