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
  const onToggleActive = vi.fn();
  render(
    createElement(GmRunHeader, {
      partyId: 'p_TEST',
      scene: makeTestScene(),
      context: '',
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
      tvView: 'auto',
      tvViewBusy: false,
      onTvViewChange: vi.fn(),
      occlusionMode: 'tactical',
      onToggleOcclusion,
      onToggleActive,
      ...overrides,
    }),
  );
  return { onToggleOcclusion, onToggleActive };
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
  it('не дублирует «В эфире: name»: единственный статус — бейдж ТВ', () => {
    renderHeader();
    // Название сцены уже стоит в шапке, поэтому чипа «Live: name» и его
    // пары «Not live / Show live» здесь нет: бейдж ТВ сам говорит, в эфире
    // ли текущая сцена (зелёный/серый), и он же отправляет её в эфир.
    expect(screen.queryByTestId('gm-run-on-tv')).toBeNull();
    expect(screen.queryByTestId('gm-run-off-tv')).toBeNull();
    expect(screen.queryByTestId('gm-run-activate')).toBeNull();
    expect(screen.queryByText('scenes.onAirNamed')).toBeNull();
    expect(screen.queryByText('scenes.showOnAir')).toBeNull();
    expect(screen.getAllByTestId('gm-run-tv-status')).toHaveLength(1);
    // Сцена не активна — бейдж-тумблер показывает «Не в эфире» и ждёт клика.
    const badge = screen.getByTestId('gm-run-tv-status');
    expect(badge.getAttribute('data-state')).toBe('off-air');
    expect(badge.textContent).toBe('scenes.notOnAir');
    expect(badge.tagName).toBe('BUTTON');
  });

  it('бейдж ТВ в шапке — тумблер: клик вызывает onToggleActive', () => {
    const scene = makeTestScene();
    const { onToggleActive } = renderHeader({
      scene,
      activeSceneId: scene.id,
    });
    const badge = screen.getByTestId('gm-run-tv-status');
    expect(badge.getAttribute('data-state')).toBe('live');
    expect(badge.textContent).toBe('scenes.onAir');
    expect(badge.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(badge);
    expect(onToggleActive).toHaveBeenCalledTimes(1);
  });
});
