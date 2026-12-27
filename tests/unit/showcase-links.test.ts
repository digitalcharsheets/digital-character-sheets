// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LoginPage from '@/app/login/page';
import { WelcomeTracks } from '@/components/parties/welcome-tracks';
import {
  InstanceConfigProvider,
  type PublicInstanceConfig,
} from '@/context/instance-config-context';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';

import { withChildren } from '@tests/support/sdk-dom';

/**
 * Ссылки на демо — это UX поверх серверного гейта: на `/login` она видна
 * только при `demo=true && presentation=false`, а welcome-ссылка — при
 * `demo=true`. Проверяем сами ветки, а не текст документации.
 */

const mocks = vi.hoisted(() => ({
  showcase: { presentation: false, demo: true },
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children?: ReactNode;
    [key: string]: unknown;
  }) => createElement('a', { href, ...props }, children),
}));

vi.mock('@/components/layout/app-frame', () => ({
  AppFrame: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));
vi.mock('@/components/identity/login/login-brand-header', () => ({
  LoginBrandHeader: () => null,
}));
vi.mock('@/components/identity/login/login-form', () => ({
  LoginForm: () => null,
}));
vi.mock('@/components/identity/login/recovery-update-form', () => ({
  RecoveryUpdateForm: () => null,
}));
vi.mock('@/components/identity/login/recovery-verify-form', () => ({
  RecoveryVerifyForm: () => null,
}));
vi.mock('@/components/identity/login/register-form', () => ({
  RegisterForm: () => null,
}));
vi.mock('@/components/identity/login/two-factor-step', () => ({
  TwoFactorStep: () => null,
}));
vi.mock('@/components/identity/login/use-login-page', () => ({
  useLoginPage: () => ({
    mode: 'login',
    modeTitle: 'Sign in',
    modeDescription: 'Use your account.',
    t: (key: string) => key,
    instance: { showcase: mocks.showcase },
    notice: null,
    error: null,
    twoFactor: false,
    username: '',
    password: '',
    consent: false,
    consentNeeded: false,
    deleteConfirm: '',
    preConsentBusy: false,
    emailReset: false,
    isFormLoading: false,
  }),
}));
vi.mock('@/components/parties/join-by-code-dialog', () => ({
  JoinByCodeDialog: () => null,
}));

function instance(showcase: {
  presentation: boolean;
  demo: boolean;
}): PublicInstanceConfig {
  return {
    privacy: { enabled: true, version: '1' },
    terms: { enabled: false, version: '1' },
    registration: { open: true },
    access: { loginRestrictedToStaff: false },
    ageMinimum: 16,
    connect: { enabled: false },
    showcase,
    links: { origin: '' },
  };
}

function renderWelcome(showcase: { presentation: boolean; demo: boolean }) {
  return render(
    createElement(
      InstanceConfigProvider,
      withChildren(
        { config: instance(showcase) },
        createElement(
          LanguageProvider,
          withChildren(
            {
              initialLanguage: 'en' as const,
              initialMessages: enTranslations,
              pluginScope: 'all' as const,
            },
            createElement(WelcomeTracks, { onDismiss: () => undefined }),
          ),
        ),
      ),
    ),
  );
}

beforeEach(() => {
  mocks.showcase = { presentation: false, demo: true };
});

afterEach(() => {
  cleanup();
});

describe('ссылка на демо на /login', () => {
  it('видна при demo=true и presentation=false', () => {
    render(createElement(LoginPage));
    const link = screen.getByTestId('login-demo-link');
    expect(link.getAttribute('href')).toBe('/demo');
  });

  it('скрыта при выключенном демо', () => {
    mocks.showcase = { presentation: false, demo: false };
    render(createElement(LoginPage));
    expect(screen.queryByTestId('login-demo-link')).toBeNull();
  });

  it('скрыта, когда включена витрина', () => {
    mocks.showcase = { presentation: true, demo: true };
    render(createElement(LoginPage));
    expect(screen.queryByTestId('login-demo-link')).toBeNull();
  });
});

describe('welcome-ссылка на демо', () => {
  it('видна при demo=true', () => {
    renderWelcome({ presentation: false, demo: true });
    expect(screen.getByTestId('welcome-gm-example')).toBeTruthy();
  });

  it('скрыта при demo=false', () => {
    renderWelcome({ presentation: true, demo: false });
    expect(screen.queryByTestId('welcome-gm-example')).toBeNull();
  });
});
