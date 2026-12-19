import { createElement, type ReactElement, type ReactNode } from 'react';

import { vi } from 'vitest';

import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';

import { withChildren } from './sdk-dom';

/**
 * ─── LANDMARK: SCENE UI TEST HARNESS ──────────────────────────────────────
 * Общая обвязка jsdom-тестов G5-диалогов и хуков: английский
 * `LanguageProvider` (реальные строки словаря) и мок `useToast`, который
 * тесты подключают одной строкой:
 *
 *   vi.mock('@/hooks/use-toast', async () =>
 *     (await import('@tests/support/scene-ui-test')).toastModuleMock);
 *
 * Мок вынесен сюда, чтобы пять тестовых файлов не повторяли один и тот же
 * каркас провайдеров и `vi.hoisted`.
 */
export const toastMock = vi.fn();

export const toastModuleMock = {
  useToast: () => ({ toast: toastMock, dismiss: vi.fn() }),
};

/**
 * Мок `useTranslation` для хуков вне `LanguageProvider`: ключ + JSON
 * подстановок (`scenes.key:{"count":1}`), чтобы проверять и ключ, и числа.
 */
export const translationModuleMock = {
  useTranslation: () => ({
    language: 'en',
    t: (key: string, vars?: Record<string, unknown>) =>
      vars === undefined ? key : `${key}:${JSON.stringify(vars)}`,
  }),
};

/** Обёртка `renderHook`/`render`: английская локаль и реальный словарь. */
export function languageWrapper({ children }: { children: ReactNode }) {
  return createElement(
    LanguageProvider,
    withChildren(
      { initialLanguage: 'en' as const, initialMessages: enTranslations },
      children,
    ),
  );
}

/** Отрисовать элемент внутри английского `LanguageProvider`. */
export function renderInEnglish(child: ReactElement) {
  return createElement(
    LanguageProvider,
    withChildren(
      { initialLanguage: 'en' as const, initialMessages: enTranslations },
      child,
    ),
  );
}
