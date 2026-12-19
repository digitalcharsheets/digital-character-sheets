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
