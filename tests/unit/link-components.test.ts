// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DisplayLinkBox } from '@/components/parties/display-link-box';
import { InvitePanel } from '@/components/parties/invite-dialog';
import {
  InstanceConfigProvider,
  type PublicInstanceConfig,
} from '@/context/instance-config-context';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';
import { GRANT_PRESETS, type PartyView } from '@/lib/parties/shared';

import { withChildren } from '@tests/support/sdk-dom';

/**
 * ─── LANDMARK: LINK COMPONENT TESTS ────────────────────────────────────────
 * Компоненты приглашения и экрана берут origin из `PublicInstanceConfig.links`
 * (серверный LAN-origin), а не из `window.location.origin`. Проверяем, что
 * ссылки в разметке действительно ведут на LAN-адрес.
 */

const ORIGIN = 'http://192.168.1.20:3000';

const displayState = vi.hoisted(() => ({
  data: {
    display: {
      active: true,
      state: 'active',
      displayable: true,
      token: 'tok-1',
      path: '/display/tok-1',
      createdAt: '2026-12-19T00:00:00.000Z',
      expiresAt: null,
    },
  },
  status: 'ready',
  setData: () => undefined,
  reload: () => undefined,
}));

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    unoptimized,
    ...rest
  }: {
    src: string;
    alt: string;
    unoptimized?: boolean;
    [key: string]: unknown;
  }) => {
    // Next-проп не является DOM-атрибутом; в jsdom он даёт warning.
    void unoptimized;
    return createElement('img', { src, alt, ...rest });
  },
}));

vi.mock('@/hooks/use-party-polling', () => ({
  usePartyPolling: () => displayState,
}));

vi.mock('@/components/tables/data/use-table-resource', () => ({
  useTableResource: () => ({
    data: { invites: [], limit: 10 },
    status: 'ready',
    reload: () => undefined,
  }),
}));

function config(origin: string): PublicInstanceConfig {
  return {
    privacy: { enabled: true, version: '1' },
    terms: { enabled: false, version: '1' },
    registration: { open: true },
    access: { loginRestrictedToStaff: false },
    ageMinimum: 16,
    connect: { enabled: true },
    showcase: { presentation: false, demo: false },
    links: { origin },
  };
}

function Wrapper({
  origin,
  children,
}: {
  origin: string;
  children?: ReactNode;
}) {
  return createElement(
    InstanceConfigProvider,
    withChildren(
      { config: config(origin) },
      createElement(
        LanguageProvider,
        withChildren(
          { initialLanguage: 'en' as const, initialMessages: enTranslations },
          children,
        ),
      ),
    ),
  );
}

const PARTY: PartyView = {
  id: 'party-1',
  name: 'Test Table',
  description: '',
  systemId: 'test-system',
  role: 'gm',
  createdAt: '2026-12-19T00:00:00.000Z',
  updatedAt: '2026-12-19T00:00:00.000Z',
  rev: 1,
  grantsRev: 1,
  archivedAt: null,
  memberCount: 0,
  grantCount: 0,
  activeGrantCount: 0,
  lastSessionAt: null,
  settings: {
    playersSeeRoster: true,
    playersSeeOtherCharacters: false,
    playersSeeHandouts: true,
    playersSeeJournal: true,
    defaultGrant: GRANT_PRESETS.full,
  },
};

afterEach(() => cleanup());

describe('ссылки в компонентах берут LAN-origin с сервера', () => {
  it('InvitePanel: ссылка приглашения ведёт на LAN /join/<code>', () => {
    render(
      createElement(
        Wrapper,
        { origin: ORIGIN },
        createElement(InvitePanel, {
          party: PARTY,
          invite: {
            code: 'ABCD1234',
            expiresAt: '2026-12-25T00:00:00.000Z',
            uses: 0,
            maxUses: 5,
            daysLeft: 5,
          },
          status: {
            active: true,
            expiresAt: '2026-12-25T00:00:00.000Z',
            uses: 0,
            maxUses: 5,
            displayable: true,
            code: 'ABCD1234',
          },
          busy: false,
          error: false,
          members: [],
          onIssue: () => undefined,
        }),
      ),
    );

    const link = screen.getByTestId('invite-link') as HTMLInputElement;
    expect(link.value).toBe(`${ORIGIN}/join/ABCD1234`);
    expect(link.value).not.toContain('localhost');
  });

  it('DisplayLinkBox: адрес и ссылка экрана ведут на LAN /display/<token>', () => {
    const { container } = render(
      createElement(
        Wrapper,
        { origin: ORIGIN },
        createElement(DisplayLinkBox, {
          partyId: 'party-1',
          audience: 'gm',
        }),
      ),
    );

    expect(screen.getByTestId('display-link-url').textContent).toBe(
      `${ORIGIN}/display/tok-1`,
    );
    const anchor = container.querySelector(
      'a[href="http://192.168.1.20:3000/display/tok-1"]',
    );
    expect(anchor).not.toBeNull();
    expect(container.innerHTML).not.toContain('localhost');
  });
});

/**
 * «Экран стола» на странице стола: блок один для мастера и игрока, но
 * роль решает, что в нём есть. Мастер всегда может выпустить/перевыпустить/
 * отозвать ссылку (на архиве/телефоне — read-only); игрок видит блок только
 * при активной ссылке и только с копированием/открытием.
 */
describe('DisplayLinkBox: возможности мастера и игрока', () => {
  const ACTIVE = {
    active: true,
    state: 'active',
    displayable: true,
    token: 'tok-1',
    path: '/display/tok-1',
    createdAt: '2026-12-19T00:00:00.000Z',
    expiresAt: null,
  };
  const NONE = { active: false, state: 'none' };
  const ARCHIVED = { active: false, state: 'archived' };

  function setDisplay(display: unknown) {
    (displayState as { data: unknown }).data = { display };
  }

  function renderBox(audience: 'gm' | 'player', readOnly = false) {
    return render(
      createElement(
        Wrapper,
        { origin: ORIGIN },
        createElement(DisplayLinkBox, {
          partyId: 'party-1',
          audience,
          readOnly,
        }),
      ),
    );
  }

  afterEach(() => {
    setDisplay(ACTIVE);
    cleanup();
  });

  it('участник без активной ссылки: блока нет вовсе', () => {
    setDisplay(NONE);
    const { container } = renderBox('player');
    expect(screen.queryByTestId('display-link-box')).toBeNull();
    expect(container.innerHTML).toBe('');
  });

  it('участник с активной ссылкой: открытие и копирование без управления', () => {
    setDisplay(ACTIVE);
    renderBox('player');
    const box = screen.getByTestId('display-link-box');
    expect(box.getAttribute('data-audience')).toBe('player');
    expect(box.getAttribute('data-state')).toBe('active');
    expect(screen.getByTestId('display-link-url').textContent).toBe(
      `${ORIGIN}/display/tok-1`,
    );
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Open screen' })).toHaveAttribute(
      'href',
      `${ORIGIN}/display/tok-1`,
    );
    expect(screen.queryByRole('button', { name: 'Create link' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reissue link' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
  });

  it('мастер без ссылки: выпуск доступен, адреса ещё нет', () => {
    setDisplay(NONE);
    renderBox('gm');
    const box = screen.getByTestId('display-link-box');
    expect(box.getAttribute('data-audience')).toBe('gm');
    expect(box.getAttribute('data-state')).toBe('none');
    expect(screen.queryByTestId('display-link-url')).toBeNull();
    expect(screen.getByRole('button', { name: 'Create link' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Reissue link' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
    expect(screen.getByText('No link yet.')).toBeTruthy();
  });

  it('мастер с активной ссылкой: перевыпуск и отзыв доступны', () => {
    setDisplay(ACTIVE);
    renderBox('gm');
    expect(screen.getByRole('button', { name: 'Reissue link' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Open screen' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Create link' })).toBeNull();
  });

  it('мастер read-only (архив/телефон): управление disabled, ссылка видна', () => {
    setDisplay(ACTIVE);
    renderBox('gm', true);
    expect(screen.getByRole('button', { name: 'Reissue link' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Copy link' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Open screen' })).toBeVisible();
    expect(screen.getByTestId('display-link-url').textContent).toBe(
      `${ORIGIN}/display/tok-1`,
    );
  });

  it('мастер на архивном столе: только статус, без выпуска и управления', () => {
    setDisplay(ARCHIVED);
    renderBox('gm', true);
    const box = screen.getByTestId('display-link-box');
    expect(box.getAttribute('data-state')).toBe('archived');
    expect(screen.queryByRole('button', { name: 'Create link' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reissue link' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
    expect(screen.queryByTestId('display-link-url')).toBeNull();
  });
});
