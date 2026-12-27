// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminOverview } from '@/components/admin/admin-overview';
import { AdminLanAccessCard } from '@/components/connect/lan-access-card';
import {
  InstanceConfigProvider,
  type PublicInstanceConfig,
} from '@/context/instance-config-context';
import { LanguageProvider } from '@/context/language-context';
import { isConnectEnabled } from '@/lib/connect/access';
import { enTranslations } from '@/lib/i18n/translations.en';
import { ruTranslations } from '@/lib/i18n/translations.ru';

import { withChildren } from '@tests/support/sdk-dom';

/**
 * ─── LANDMARK: CONNECT ADMIN CARD TESTS ────────────────────────────────────
 * Карточка «Доступ по локальной сети» в `/admin`: видна при LAN-режиме или
 * приватном пресете (`PublicInstanceConfig.connect.enabled`), скрыта в
 * публичном HTTPS. Проверяются обе локали, ссылка на `/connect`, отсутствие
 * карточки в публичной конфигурации и то, что `AdminOverview` действительно
 * её рендерит (а не только экспортирует компонент).
 */

vi.mock('next/link', async () => {
  const { LinkMock } = await import('@tests/support/next-link');
  return { default: LinkMock };
});

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const STATS = {
  success: true,
  stats: {
    totalUsers: 3,
    admins: 1,
    blocked: 0,
    deletedUsers: 0,
    totalCharacters: 2,
  },
  activity: {
    logins24h: 1,
    logins7d: 2,
    sessionsActive: 1,
    sessionsLastHour: 1,
    uniqueUsersLastHour: 1,
  },
  server: {
    uptimeSeconds: 3600,
    load1: 0.1,
    load5: 0.2,
    load15: 0.3,
    cpuCount: 4,
    memoryRss: 50 * 1024 * 1024,
    heapUsed: 20 * 1024 * 1024,
    diskTotal: 10 * 1024 ** 3,
    diskFree: 5 * 1024 ** 3,
  },
};

function config(connectEnabled: boolean): PublicInstanceConfig {
  return {
    privacy: { enabled: true, version: '1' },
    terms: { enabled: false, version: '1' },
    registration: { open: true },
    access: { loginRestrictedToStaff: false },
    ageMinimum: 16,
    connect: { enabled: connectEnabled },
    showcase: { presentation: false, demo: false },
    links: { origin: '' },
  };
}

function Wrapper({
  language = 'en',
  connectEnabled = true,
  children,
}: {
  language?: 'en' | 'ru';
  connectEnabled?: boolean;
  children?: ReactNode;
}) {
  const messages = language === 'ru' ? ruTranslations : enTranslations;
  return createElement(
    InstanceConfigProvider,
    withChildren(
      { config: config(connectEnabled) },
      createElement(
        LanguageProvider,
        // Срез словаря не задаём: для `/admin` layout отдаёт все плагины, и
        // LanguageProvider не должен догружать словари в фоне во время теста.
        withChildren(
          { initialLanguage: language, initialMessages: messages },
          children,
        ),
      ),
    ),
  );
}

function renderWith(
  node: ReactNode,
  options: { language?: 'en' | 'ru'; connectEnabled?: boolean } = {},
) {
  return render(node, {
    wrapper: ({ children }: { children?: ReactNode }) =>
      createElement(Wrapper, { ...options }, children),
  });
}

const fetchMock = vi.fn(async () => ({
  ok: true,
  status: 200,
  json: async () => STATS,
}));

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('isConnectEnabled: когда доступен локальный доступ', () => {
  it('включает LAN-режим и приватный пресет, но не публичный HTTPS', () => {
    expect(
      isConnectEnabled({ env: { DCS_LAN: '1' }, privacyEnabled: true }),
    ).toBe(true);
    expect(isConnectEnabled({ env: {}, privacyEnabled: false })).toBe(true);
    expect(isConnectEnabled({ env: {}, privacyEnabled: true })).toBe(false);
    expect(
      isConnectEnabled({ env: { DCS_LAN: '0' }, privacyEnabled: true }),
    ).toBe(false);
  });
});

describe('карточка «Доступ по локальной сети»', () => {
  it('en: видна при LAN/private и ведёт на /connect', () => {
    renderWith(createElement(AdminLanAccessCard), { connectEnabled: true });

    const card = screen.getByTestId('admin-lan-access');
    expect(card).toBeInTheDocument();
    expect(card).toHaveTextContent(enTranslations['admin.lanAccessTitle']);
    expect(card).toHaveTextContent(
      enTranslations['admin.lanAccessDescription'],
    );
    expect(screen.getByTestId('admin-lan-access-link')).toHaveAttribute(
      'href',
      '/connect',
    );
  });

  it('ru: переводит заголовок, описание и действие', () => {
    renderWith(createElement(AdminLanAccessCard), {
      connectEnabled: true,
      language: 'ru',
    });

    const card = screen.getByTestId('admin-lan-access');
    expect(card).toHaveTextContent(ruTranslations['admin.lanAccessTitle']);
    expect(card).toHaveTextContent(
      ruTranslations['admin.lanAccessDescription'],
    );
    expect(screen.getByTestId('admin-lan-access-link')).toHaveTextContent(
      ruTranslations['admin.lanAccessAction'],
    );
  });

  it('в публичном режиме не рендерится', () => {
    const view = renderWith(createElement(AdminLanAccessCard), {
      connectEnabled: false,
    });

    expect(screen.queryByTestId('admin-lan-access')).not.toBeInTheDocument();
    expect(view.container).toBeEmptyDOMElement();
  });
});

describe('AdminOverview: карточка встроена в обзор', () => {
  it('LAN/private: карточка появляется после загрузки статистики', async () => {
    renderWith(createElement(AdminOverview), { connectEnabled: true });

    expect(await screen.findByTestId('admin-lan-access')).toBeInTheDocument();
    expect(await screen.findAllByTestId('admin-stat-value')).not.toHaveLength(
      0,
    );
  });

  it('публичный HTTPS: карточки нет, статистика на месте', async () => {
    renderWith(createElement(AdminOverview), { connectEnabled: false });

    expect(await screen.findAllByTestId('admin-stat-value')).not.toHaveLength(
      0,
    );
    expect(screen.queryByTestId('admin-lan-access')).not.toBeInTheDocument();
  });
});
