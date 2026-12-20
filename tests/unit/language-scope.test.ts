// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanguageProvider, useTranslation } from '@/context/language-context';

import { withChildren } from '@tests/support/sdk-dom';

/**
 * Срез словаря плагинов после core-only маршрута.
 *
 * `/login` грузит только ядро (Q14), а возврат в приложение обязан снова
 * догрузить все плагины. Сравнение с начальным `pluginScope` пропа пропускало
 * этот возврат: после входа/регистрации имена редакций и подписи плагинов
 * оставались сырыми ключами до полной перезагрузки страницы.
 */

const nav = vi.hoisted(() => ({ pathname: '/' }));
const loadSpy = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
}));

vi.mock('@/lib/i18n/load', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/i18n/load')>();
  return {
    ...actual,
    loadTranslations: (...args: Parameters<typeof actual.loadTranslations>) =>
      loadSpy(...args),
  };
});

const ALL_MESSAGES = {
  'common.createNew': 'Create',
  'plugin.demo.name': 'Demo Edition',
};
const CORE_MESSAGES = { 'common.createNew': 'Create' };

function Probe() {
  const { t, tUnsafe } = useTranslation();
  return createElement(
    'span',
    { 'data-testid': 'probe' },
    `${t('common.createNew')} / ${tUnsafe('plugin.demo.name')}`,
  );
}

function provider(children: ReturnType<typeof createElement>) {
  return createElement(
    LanguageProvider,
    withChildren(
      {
        initialLanguage: 'en' as const,
        initialMessages: ALL_MESSAGES,
        pluginScope: 'all' as const,
      },
      children,
    ),
  );
}

function renderProvider() {
  return render(provider(createElement(Probe)));
}

beforeEach(() => {
  nav.pathname = '/';
  document.cookie = 'dcs_language=en; path=/';
  loadSpy.mockReset();
  loadSpy.mockImplementation(async (_language, scope) =>
    scope === 'all' ? ALL_MESSAGES : CORE_MESSAGES,
  );
});

afterEach(() => {
  cleanup();
});

describe('срез словаря при клиентских переходах', () => {
  it('возвращает словари плагинов после core-only маршрута', async () => {
    const view = renderProvider();
    expect(screen.getByTestId('probe').textContent).toBe(
      'Create / Demo Edition',
    );

    nav.pathname = '/login';
    view.rerender(provider(createElement(Probe)));
    await waitFor(() =>
      expect(screen.getByTestId('probe').textContent).toBe(
        'Create / plugin.demo.name',
      ),
    );
    expect(loadSpy).toHaveBeenCalledWith('en', []);

    nav.pathname = '/new';
    view.rerender(provider(createElement(Probe)));
    await waitFor(() =>
      expect(screen.getByTestId('probe').textContent).toBe(
        'Create / Demo Edition',
      ),
    );
    expect(loadSpy).toHaveBeenCalledWith('en', 'all');
    expect(loadSpy).toHaveBeenCalledTimes(2);
  });
});
