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
 * корень и передаёт режим в DioramaSvg/SceneSvg. Переключатель есть только
 * на ТВ-ширине; на планшете остаётся плоская карта и тактический режим.
 */

const captured = vi.hoisted(() => ({
  diorama: null as { occlusionMode?: string } | null,
  flat: null as { occlusionMode?: string; view?: string } | null,
}));

vi.mock('next/link', async () => {
  const { LinkMock } = await import('@tests/support/next-link');
  return { default: LinkMock };
});

vi.mock('@/components/scene/diorama-svg', async () => {
  const { createElement: h } = await import('react');
  return {
    DioramaSvg: (props: { occlusionMode?: string }) => {
      captured.diorama = { occlusionMode: props.occlusionMode };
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
    SceneSvg: (props: { occlusionMode?: string; view?: string }) => {
      captured.flat = { occlusionMode: props.occlusionMode, view: props.view };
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
  initiative: null,
  view: null,
};

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    value: width,
    writable: true,
    configurable: true,
  });
}

function renderScreen() {
  render(
    createElement(
      LanguageProvider,
      withChildren(
        {
          initialLanguage: 'en' as const,
          initialMessages: enTranslations,
        },
        createElement(DisplayScreen, {
          token: 'ABCD-EFGH-JKMN-PQRS',
          initialPayload: PAYLOAD,
        }),
      ),
    ),
  );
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
    expect(window.localStorage.getItem(OCCLUSION_STORAGE_KEY)).toBe(
      'cinematic',
    );

    fireEvent.click(screen.getByTestId('display-view-flat'));
    expect(captured.flat?.view).toBe('flat');
    expect(captured.flat?.occlusionMode).toBe('cinematic');

    fireEvent.click(screen.getByTestId('display-view-skew'));
    expect(captured.flat?.view).toBe('skew');
    expect(captured.flat?.occlusionMode).toBe('cinematic');

    fireEvent.click(screen.getByTestId('display-occlusion-toggle'));
    expect(
      screen.getByTestId('display-screen').getAttribute('data-occlusion-mode'),
    ).toBe('tactical');
    expect(captured.flat?.occlusionMode).toBe('tactical');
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
  });
});
