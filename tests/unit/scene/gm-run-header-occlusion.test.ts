// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GmRunHeader } from '@/components/parties/gm-run-header';

import { makeTestScene } from '@tests/support/scene-fixtures';

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

// Статус ТВ в шапке опрашивает API; для переключателя режима он не нужен.
vi.mock('@/hooks/use-party-polling', () => ({
  usePartyPolling: () => ({ data: undefined }),
}));

afterEach(() => cleanup());

/**
 * ─── LANDMARK: GM RUN HEADER OCCLUSION ────────────────────────────────────
 * Кнопка рентген-режима в шапке ведения стоит рядом с селектором вида ТВ:
 * иконка Eye/EyeOff, aria-pressed по cinematic, подпись текущего режима и
 * title-подсказка. На телефоне (readOnly) блока вида и кнопки нет.
 */

function renderHeader(
  overrides: Partial<Parameters<typeof GmRunHeader>[0]> = {},
) {
  const onToggleOcclusion = vi.fn();
  render(
    createElement(GmRunHeader, {
      partyId: 'p_TEST',
      scene: makeTestScene(),
      context: '',
      isActive: true,
      readOnly: false,
      saving: false,
      dirty: false,
      saveStatus: 'saved',
      canUndo: false,
      canRedo: false,
      onUndo: vi.fn(),
      onRedo: vi.fn(),
      onSaveNow: vi.fn(),
      onEditScene: vi.fn(),
      onBack: vi.fn(),
      onActivate: vi.fn(),
      tvView: 'auto',
      tvViewBusy: false,
      onTvViewChange: vi.fn(),
      occlusionMode: 'tactical',
      onToggleOcclusion,
      ...overrides,
    }),
  );
  return { onToggleOcclusion };
}

describe('GmRunHeader: переключатель режима перекрытий', () => {
  it('рядом с селектором вида показывает tactical с иконкой Eye и переключает режим', () => {
    const { onToggleOcclusion } = renderHeader();
    const select = screen.getByTestId('gm-run-tv-view');
    const toggle = screen.getByTestId('gm-run-occlusion-toggle');
    expect(select.parentElement?.contains(toggle)).toBe(true);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('display.occlusionToggle');
    expect(toggle.getAttribute('title')).toBe('display.occlusionTacticalHint');
    expect(toggle.textContent).toContain('display.occlusionTactical');
    expect(toggle.querySelector('svg')?.getAttribute('class')).toContain(
      'lucide-eye',
    );
    expect(toggle.querySelector('svg')?.getAttribute('class')).not.toContain(
      'lucide-eye-off',
    );

    fireEvent.click(toggle);
    expect(onToggleOcclusion).toHaveBeenCalledTimes(1);
  });

  it('в cinematic показывает EyeOff, aria-pressed=true и подпись режима', () => {
    renderHeader({ occlusionMode: 'cinematic' });
    const toggle = screen.getByTestId('gm-run-occlusion-toggle');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.getAttribute('title')).toBe('display.occlusionCinematicHint');
    expect(toggle.textContent).toContain('display.occlusionCinematic');
    expect(toggle.querySelector('svg')?.getAttribute('class')).toContain(
      'lucide-eye-off',
    );
  });

  it('на телефоне (readOnly) селектора вида и переключателя нет', () => {
    renderHeader({ readOnly: true });
    expect(screen.queryByTestId('gm-run-tv-view')).toBeNull();
    expect(screen.queryByTestId('gm-run-occlusion-toggle')).toBeNull();
  });
});

describe('GmRunHeader: статус эфира', () => {
  it('активная сцена: один бейдж «В эфире: name» в шапке', () => {
    renderHeader({ isActive: true });
    expect(screen.getByTestId('gm-run-on-tv').textContent).toContain(
      'scenes.onAirNamed',
    );
    expect(screen.queryByTestId('gm-run-off-tv')).toBeNull();
    expect(screen.queryByTestId('gm-run-activate')).toBeNull();
    expect(screen.queryByText('scenes.onScreen')).toBeNull();
    expect(screen.queryByText('scenes.onAir')).toBeNull();
  });

  it('неактивная: «Не в эфире» и кнопка «Показать в эфире»', () => {
    renderHeader({ isActive: false });
    expect(screen.getByTestId('gm-run-off-tv').textContent).toBe(
      'scenes.notOnAir',
    );
    expect(screen.getByTestId('gm-run-activate').textContent).toContain(
      'scenes.showOnAir',
    );
    expect(screen.queryByTestId('gm-run-on-tv')).toBeNull();
    expect(screen.queryByText('scenes.notOnTv')).toBeNull();
    expect(screen.queryByText('scenes.showOnScreen')).toBeNull();
  });
});
