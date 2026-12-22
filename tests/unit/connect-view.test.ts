// @vitest-environment jsdom
import { createElement, type ComponentProps, type ReactNode } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConnectView } from '@/components/connect/connect-view';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';
import { ruTranslations } from '@/lib/i18n/translations.ru';
import { qrSvgDataUrl } from '@/lib/qr-svg';

import { withChildren } from '@tests/support/sdk-dom';

/**
 * ─── LANDMARK: CONNECT VIEW TESTS ──────────────────────────────────────────
 * Разметка публичной страницы `/connect` в обеих локалях: QR на LAN-адрес
 * (не на loopback), текстовая ссылка рядом, три шага, предупреждение о
 * доверенной сети, ссылка на `/`, а без LAN-адресов — понятное сообщение с
 * loopback-подсказкой и без QR.
 *
 * `AppFrame` подменён лёгкой обёрткой: шапка/подвал тянут сессию, профиль и
 * `/api/version`, а здесь проверяется содержимое страницы. Пропсы каркаса
 * (variant/width/header) при этом фиксируются.
 */

const frame = vi.hoisted(() => ({
  variant: undefined as string | undefined,
  width: undefined as string | undefined,
  authAction: undefined as string | undefined,
}));

vi.mock('@/components/layout/app-frame', async () => {
  const { createElement: h } = await import('react');
  return {
    AppFrame: (props: {
      children?: import('react').ReactNode;
      variant?: string;
      width?: string;
      header?: { authAction?: string };
    }) => {
      frame.variant = props.variant;
      frame.width = props.width;
      frame.authAction = props.header?.authAction;
      return h('div', { 'data-testid': 'app-frame' }, props.children);
    },
  };
});

vi.mock('next/link', async () => {
  const { LinkMock } = await import('@tests/support/next-link');
  return { default: LinkMock };
});

vi.mock('next/navigation', () => ({
  usePathname: () => '/connect',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const LAN_URL = 'http://192.168.1.10:3000';
const LINK_LOCAL_URL = 'http://169.254.5.6:3000';
const OVERRIDE_URL = 'http://192.168.1.20:3000';

/** Пропсы берём из самой компоненты, чтобы не экспортировать тест-символ. */
type ConnectViewProps = ComponentProps<typeof ConnectView>;

function Wrapper({
  language,
  children,
}: {
  language: 'en' | 'ru';
  children?: ReactNode;
}) {
  const messages = language === 'ru' ? ruTranslations : enTranslations;
  return createElement(
    LanguageProvider,
    withChildren(
      { initialLanguage: language, initialMessages: messages, pluginScope: [] },
      children,
    ),
  );
}

function renderView(
  language: 'en' | 'ru',
  props: Omit<ConnectViewProps, 'siteName'> & { siteName?: string },
) {
  const full: ConnectViewProps = { siteName: 'Test Table', ...props };
  return render(createElement(ConnectView, full), {
    wrapper: ({ children }: { children?: ReactNode }) =>
      createElement(Wrapper, { language }, children),
  });
}

beforeEach(() => {
  frame.variant = undefined;
  frame.width = undefined;
  frame.authAction = undefined;
});

afterEach(() => {
  cleanup();
});

describe('/connect: en', () => {
  it('рисует QR на LAN-адрес, ссылку, 3 шага, предупреждение и ссылку на /', () => {
    renderView('en', {
      urls: [
        { url: LAN_URL, kind: 'lan' },
        { url: LINK_LOCAL_URL, kind: 'link-local' },
      ],
      loopbackUrl: 'http://localhost:3000',
    });

    expect(screen.getByTestId('connect-page')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      enTranslations['connect.title'],
    );
    expect(screen.getByTestId('connect-page')).toHaveTextContent('Test Table');

    const qr = screen.getByTestId('connect-qr');
    expect(qr).toHaveAttribute('src', qrSvgDataUrl(LAN_URL));
    expect(qr).toHaveAttribute(
      'alt',
      enTranslations['connect.qrAlt'].replace('{url}', LAN_URL),
    );

    const link = screen.getByTestId('connect-url');
    expect(link).toHaveAttribute('href', LAN_URL);
    expect(link).toHaveTextContent(LAN_URL);
    // Тёмная тема: ссылки идут мягким primary-foreground (text-primary на
    // карточке даёт 2.78:1), см. theme-contrast.test.ts.
    expect(link).toHaveClass('text-primary-soft-foreground');

    const extra = screen.getAllByTestId('connect-url-extra');
    expect(extra).toHaveLength(1);
    expect(extra[0]).toHaveAttribute('href', LINK_LOCAL_URL);
    expect(extra[0]).toHaveClass('text-primary-soft-foreground');
    expect(screen.getByTestId('connect-link-local-hint')).toHaveTextContent(
      enTranslations['connect.linkLocalHint'],
    );

    for (const step of [1, 2, 3]) {
      expect(screen.getByTestId(`connect-step-${step}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('connect-warning')).toHaveTextContent(
      enTranslations['connect.warningTitle'],
    );
    expect(screen.getByTestId('connect-warning')).toHaveTextContent(
      enTranslations['connect.warningBody'],
    );
    expect(screen.getByTestId('connect-home-link')).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.queryByTestId('connect-empty')).not.toBeInTheDocument();
  });

  it('передаёт каркасу document/reading и обычную шапку', () => {
    renderView('en', {
      urls: [{ url: LAN_URL, kind: 'lan' }],
      loopbackUrl: 'http://localhost:3000',
    });

    expect(frame.variant).toBe('document');
    expect(frame.width).toBe('reading');
    expect(frame.authAction).toBe('auto');
  });
});

describe('/connect: ru', () => {
  it('переводит заголовок, шаги, предупреждение и alt QR; сырых ключей нет', () => {
    renderView('ru', {
      urls: [{ url: LAN_URL, kind: 'lan' }],
      loopbackUrl: 'http://localhost:3000',
    });

    const url = LAN_URL;
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      ruTranslations['connect.title'],
    );
    expect(screen.getByTestId('connect-page')).toHaveTextContent(
      ruTranslations['connect.subtitle'].replace('{name}', 'Test Table'),
    );
    expect(screen.getByTestId('connect-warning')).toHaveTextContent(
      ruTranslations['connect.warningTitle'],
    );
    // «Wi-Fi» согласовано как сеть: «Wi-Fi-сети», а не «в общедоступной Wi-Fi».
    expect(screen.getByTestId('connect-page')).toHaveTextContent(
      'в той же Wi-Fi-сети',
    );
    expect(screen.getByTestId('connect-warning')).toHaveTextContent(
      'в общедоступных Wi-Fi-сетях',
    );
    expect(screen.getByTestId('connect-step-1')).toHaveTextContent(
      'Подключитесь к той же Wi-Fi-сети',
    );
    expect(screen.getByTestId('connect-step-3')).toHaveTextContent(
      ruTranslations['connect.step3Title'],
    );
    expect(screen.getByTestId('connect-qr')).toHaveAttribute(
      'alt',
      ruTranslations['connect.qrAlt'].replace('{url}', url),
    );
    expect(screen.getByTestId('connect-url')).toHaveTextContent(url);
    expect(screen.getByTestId('connect-home-link')).toHaveTextContent(
      ruTranslations['connect.openApp'],
    );
    // Ни один ключ не просочился в текст как есть.
    expect(document.body.textContent ?? '').not.toMatch(/\bconnect\./u);
  });
});

describe('/connect: крайние случаи', () => {
  it('override-адрес кодируется в QR, лишних подсказок нет', () => {
    renderView('en', {
      urls: [{ url: OVERRIDE_URL, kind: 'override' }],
      loopbackUrl: 'http://localhost:3000',
    });

    expect(screen.getByTestId('connect-qr')).toHaveAttribute(
      'src',
      qrSvgDataUrl(OVERRIDE_URL),
    );
    expect(screen.getByTestId('connect-url')).toHaveAttribute(
      'href',
      OVERRIDE_URL,
    );
    expect(screen.queryByTestId('connect-url-extra')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('connect-link-local-hint'),
    ).not.toBeInTheDocument();
  });

  it('без LAN-адресов: нет QR, есть сообщение и loopback-ссылка', () => {
    renderView('en', {
      urls: [],
      loopbackUrl: 'http://localhost:3000',
    });

    expect(screen.queryByTestId('connect-qr')).not.toBeInTheDocument();
    expect(screen.queryByTestId('connect-url')).not.toBeInTheDocument();
    expect(screen.getByTestId('connect-empty')).toHaveTextContent(
      enTranslations['connect.emptyTitle'],
    );
    expect(screen.getByTestId('connect-empty')).toHaveTextContent(
      enTranslations['connect.emptyBody'],
    );
    expect(screen.getByTestId('connect-loopback')).toHaveAttribute(
      'href',
      'http://localhost:3000',
    );
    expect(screen.getByTestId('connect-loopback')).toHaveClass(
      'text-primary-soft-foreground',
    );
    expect(screen.getByTestId('connect-warning')).toBeInTheDocument();
    expect(screen.getByTestId('connect-steps')).toBeInTheDocument();
    expect(screen.getByTestId('connect-home-link')).toHaveAttribute(
      'href',
      '/',
    );
  });
});
