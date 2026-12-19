import { type ReactElement } from 'react';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ConnectPage, { dynamic, generateMetadata } from '@/app/connect/page';
import type { ConnectUrl } from '@/lib/connect/types';
import { enTranslations } from '@/lib/i18n/translations.en';
import { ruTranslations } from '@/lib/i18n/translations.ru';
import { isCoreOnlyPath } from '@/lib/navigation/core-paths';

/** Пропсы, которые серверная страница передаёт `ConnectView`. */
interface ConnectViewProps {
  siteName: string;
  urls: ConnectUrl[];
  loopbackUrl: string;
}

/**
 * ─── LANDMARK: CONNECT PAGE TESTS ──────────────────────────────────────────
 * Серверная часть `/connect`: `force-dynamic`, выбор среза словаря (ядро),
 * список LAN-адресов из заголовков запроса и интерфейсов, override
 * `DCS_CONNECT_URL`, loopback-подсказка без LAN и локализованные метаданные
 * с `noindex`. Разметку и i18n проверяет `connect-view.test.ts`.
 */

interface HeaderState {
  headers: Headers;
  cookies: Map<string, string>;
  privacyEnabled: boolean;
}

interface OsState {
  interfaces: Record<
    string,
    { address: string; family: string | number; internal: boolean }[]
  >;
}

const state = vi.hoisted<HeaderState>(() => ({
  headers: new Headers(),
  cookies: new Map<string, string>(),
  privacyEnabled: true,
}));
const osState = vi.hoisted<OsState>(() => ({ interfaces: {} }));

vi.mock('next/headers', () => ({
  headers: async () => state.headers,
  cookies: async () => ({
    get: (name: string) => {
      const value = state.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
  }),
}));

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>();
  return { ...actual, networkInterfaces: () => osState.interfaces };
});

vi.mock('@/lib/site-name', () => ({
  resolveSiteName: async () => 'Test Table',
}));

vi.mock('@/lib/config', () => ({
  getInstanceConfig: () => ({
    legal: { privacy: { enabled: state.privacyEnabled } },
  }),
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const LAN = {
  eth0: [{ address: '192.168.1.10', family: 'IPv4', internal: false }],
  wlan0: [{ address: '169.254.5.6', family: 'IPv4', internal: false }],
};

async function renderPage(): Promise<ConnectViewProps> {
  const element = (await ConnectPage()) as ReactElement<ConnectViewProps>;
  return element.props;
}

beforeEach(() => {
  state.headers = new Headers();
  state.cookies.clear();
  state.privacyEnabled = true;
  osState.interfaces = {};
  vi.stubEnv('DCS_CONNECT_URL', '');
  vi.stubEnv('PORT', '');
  vi.stubEnv('DCS_LAN', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('/connect: серверная страница', () => {
  it('force-dynamic и ядро словаря: /connect в CORE_ONLY_PATHS', () => {
    expect(dynamic).toBe('force-dynamic');
    expect(isCoreOnlyPath('/connect')).toBe(true);
    expect(isCoreOnlyPath('/connect/')).toBe(true);
    expect(isCoreOnlyPath('/connectx')).toBe(false);
    expect(isCoreOnlyPath('/login')).toBe(true);
    expect(isCoreOnlyPath('/reset-password')).toBe(true);
    expect(isCoreOnlyPath('/verify-email')).toBe(true);
    expect(isCoreOnlyPath('/error/403')).toBe(true);
    expect(isCoreOnlyPath('/share/abc')).toBe(false);
    expect(isCoreOnlyPath('/about')).toBe(true);
  });

  it('собирает LAN-URL из Host и интерфейсов; localhost в список не попадает', async () => {
    state.headers = new Headers({ host: 'localhost:3000' });
    osState.interfaces = LAN;

    const props = await renderPage();

    expect(props.siteName).toBe('Test Table');
    expect(props.urls).toEqual([
      { url: 'http://192.168.1.10:3000', kind: 'lan' },
      { url: 'http://169.254.5.6:3000', kind: 'link-local' },
    ]);
    expect(props.loopbackUrl).toBe('http://localhost:3000');
  });

  it('схема и порт берутся из запроса (HTTPS за прокси)', async () => {
    state.headers = new Headers({
      host: '192.168.1.10',
      'x-forwarded-host': '192.168.1.10:3443',
      'x-forwarded-proto': 'https',
    });
    osState.interfaces = LAN;

    const props = await renderPage();

    expect(props.urls[0].url).toBe('https://192.168.1.10:3443');
  });

  it('DCS_CONNECT_URL подменяет LAN-адреса (фиксация адреса для эталонов)', async () => {
    vi.stubEnv('DCS_CONNECT_URL', 'http://192.168.1.20:3000');
    state.headers = new Headers({ host: 'localhost:9999' });
    osState.interfaces = LAN;

    const props = await renderPage();

    expect(props.urls).toEqual([
      { url: 'http://192.168.1.20:3000', kind: 'override' },
    ]);
  });

  it('в публичном HTTPS страница закрыта (404)', async () => {
    vi.stubEnv('DCS_LAN', '');
    state.privacyEnabled = true;
    state.headers = new Headers({ host: 'dcsheets.space' });
    osState.interfaces = LAN;

    await expect(renderPage()).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('приватный пресет открывает страницу без DCS_LAN', async () => {
    vi.stubEnv('DCS_LAN', '');
    state.privacyEnabled = false;
    state.headers = new Headers({ host: 'localhost:3000' });
    osState.interfaces = LAN;

    const props = await renderPage();

    expect(props.urls[0]).toEqual({
      url: 'http://192.168.1.10:3000',
      kind: 'lan',
    });
  });

  it('без LAN-адресов отдаёт пустой список и loopback-подсказку', async () => {
    state.headers = new Headers({ host: 'localhost:3000' });
    osState.interfaces = {
      eth0: [{ address: '8.8.8.8', family: 'IPv4', internal: false }],
    };

    const props = await renderPage();

    expect(props.urls).toEqual([]);
    expect(props.loopbackUrl).toBe('http://localhost:3000');
  });
});

describe('/connect: метаданные', () => {
  it('en по умолчанию: локализованный заголовок и robots noindex', async () => {
    state.headers = new Headers({ 'accept-language': 'en-US,en;q=0.9' });

    const metadata = await generateMetadata();

    expect(metadata.title).toBe(enTranslations['connect.metaTitle']);
    expect(metadata.description).toBe(
      enTranslations['connect.metaDescription'],
    );
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(enTranslations['connect.metaTitle']).not.toBe(
      ruTranslations['connect.metaTitle'],
    );
  });

  it('ru из cookie dcs_language: заголовок и описание на русском', async () => {
    state.cookies.set('dcs_language', 'ru');
    state.headers = new Headers({ 'accept-language': 'en-US' });

    const metadata = await generateMetadata();

    expect(metadata.title).toBe(ruTranslations['connect.metaTitle']);
    expect(metadata.description).toBe(
      ruTranslations['connect.metaDescription'],
    );
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
