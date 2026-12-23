// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GmRunTvStatus } from '@/components/parties/gm-run-tv-status';

const { polling } = vi.hoisted(() => ({
  polling: {
    data: undefined as
      | {
          display?: {
            active: boolean;
            state?:
              'none' | 'active' | 'stale' | 'expired' | 'archived' | 'blocked';
          };
        }
      | undefined,
  },
}));

vi.mock('@/hooks/use-party-polling', () => ({
  usePartyPolling: () => polling,
}));

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars?.name ? `${key}:${String(vars.name)}` : key,
  }),
}));

afterEach(() => cleanup());

beforeEach(() => {
  polling.data = undefined;
});

/**
 * ─── LANDMARK: GM RUN TV STATUS ───────────────────────────────────────────
 * Бейдж в шапке ведения — тумблер эфира текущей сцены: «В эфире»/«Live» и
 * «Не в эфире»/«Not live». Клик работает в обе стороны: включает сцену или
 * снимает её (ТВ показывает заглушку). Причина неактивной ссылки ТВ остаётся
 * в `title`; на телефоне (readOnly) бейдж — статус без клика.
 */
function renderStatus(
  overrides: Partial<Parameters<typeof GmRunTvStatus>[0]> = {},
) {
  const onToggleActive = vi.fn();
  render(
    createElement(GmRunTvStatus, {
      partyId: 'p_TEST',
      active: true,
      sceneName: 'Hall of the drowned',
      onToggleActive,
      ...overrides,
    }),
  );
  return { onToggleActive };
}

describe('GmRunTvStatus', () => {
  it('сцена в эфире — зелёный «Live», клик снимает её с эфира', () => {
    polling.data = { display: { active: true, state: 'active' } };
    const { onToggleActive } = renderStatus();
    const badge = screen.getByTestId('gm-run-tv-status');
    expect(badge.tagName).toBe('BUTTON');
    expect(badge.getAttribute('data-state')).toBe('live');
    expect(badge.getAttribute('data-action')).toBe('hide');
    expect(badge.getAttribute('data-link')).toBe('live');
    expect(badge.getAttribute('aria-pressed')).toBe('true');
    expect(badge.textContent).toBe('scenes.onAir');
    expect(badge.getAttribute('aria-label')).toBe(
      'scenes.hideFromAirNamed:Hall of the drowned',
    );
    expect(badge.getAttribute('title')).toBe(
      'scenes.hideFromAirNamed:Hall of the drowned',
    );
    fireEvent.click(badge);
    expect(onToggleActive).toHaveBeenCalledTimes(1);
  });

  it('сцена не в эфире — серый «Not live», клик отправляет её в эфир', () => {
    polling.data = { display: { active: true, state: 'active' } };
    const { onToggleActive } = renderStatus({
      active: false,
      sceneName: 'East chamber',
    });
    const badge = screen.getByTestId('gm-run-tv-status');
    expect(badge.tagName).toBe('BUTTON');
    expect(badge.getAttribute('data-state')).toBe('off-air');
    expect(badge.getAttribute('data-action')).toBe('show');
    expect(badge.getAttribute('aria-pressed')).toBe('false');
    expect(badge.textContent).toBe('scenes.notOnAir');
    expect(badge.getAttribute('aria-label')).toBe(
      'scenes.showOnAirNamed:East chamber',
    );
    fireEvent.click(badge);
    expect(onToggleActive).toHaveBeenCalledTimes(1);
  });

  it('readOnly (без onToggleActive): бейдж — статус, не кнопка', () => {
    polling.data = { display: { active: true, state: 'active' } };
    renderStatus({ active: false, onToggleActive: undefined });
    const badge = screen.getByTestId('gm-run-tv-status');
    expect(badge.tagName).toBe('SPAN');
    expect(badge.getAttribute('data-state')).toBe('off-air');
    expect(badge.getAttribute('data-active')).toBe('false');
    expect(badge.getAttribute('aria-pressed')).toBeNull();
    expect(badge.textContent).toBe('scenes.notOnAir');
    expect(badge.getAttribute('data-action')).toBeNull();
  });

  it('ссылка ТВ не активна — причина в title, тумблер сцены остаётся', () => {
    polling.data = { display: { active: false, state: 'expired' } };
    const { onToggleActive } = renderStatus();
    const badge = screen.getByTestId('gm-run-tv-status');
    expect(badge.getAttribute('data-link')).toBe('expired');
    expect(badge.getAttribute('data-state')).toBe('live');
    expect(badge.textContent).toBe('scenes.onAir');
    expect(badge.getAttribute('title')).toBe(
      'scenes.hideFromAirNamed:Hall of the drowned · scenes.screenExpired',
    );
    fireEvent.click(badge);
    expect(onToggleActive).toHaveBeenCalledTimes(1);
  });

  it('пока ссылка ТВ не опрошена — без причины в title, клик работает', () => {
    renderStatus({ active: false, sceneName: null });
    const badge = screen.getByTestId('gm-run-tv-status');
    expect(badge.getAttribute('data-link')).toBe('checking');
    expect(badge.getAttribute('aria-label')).toBe('scenes.showOnAir');
    expect(badge.getAttribute('title')).toBe('scenes.showOnAir');
    fireEvent.click(badge);
  });

  it('без имени сцены action-подписи берут общие ключи', () => {
    polling.data = { display: { active: true, state: 'active' } };
    renderStatus({ active: true, sceneName: null });
    const badge = screen.getByTestId('gm-run-tv-status');
    expect(badge.getAttribute('aria-label')).toBe('scenes.hideFromAir');
    expect(badge.textContent).toBe('scenes.onAir');
  });
});
