// @vitest-environment jsdom
import { createRequire } from 'node:module';

import { createElement } from 'react';

import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Toaster } from '@/components/ui/toaster';
import { LanguageProvider } from '@/context/language-context';
import { toast } from '@/hooks/use-toast';
import { enTranslations } from '@/lib/i18n/translations.en';
import { ruTranslations } from '@/lib/i18n/translations.ru';

import { withChildren } from '@tests/support/sdk-dom';

/**
 * ─── LANDMARK: TOAST CLOSE A11Y ───────────────────────────────────────────
 * Кнопка закрытия тоста — иконочная (`X`), поэтому без доступного имени axe
 * валит `button-name` (critical), как только тост виден. Имя берётся из
 * существующего `common.close` без новых ключей, а сама иконка скрыта от
 * скринридера: имя не должно дублироваться.
 *
 * Правило `button-name` гоняем настоящим axe-core в jsdom. Прямой импорт
 * `axe-core` запрещён knip (пакет не объявлен в package.json, его тянет
 * `@axe-core/playwright`); ядро берём через резолв от уже объявленного
 * `@axe-core/playwright`, тем же способом, каким его инжектит visual-харнесс.
 */
interface AxeNode {
  target: unknown[];
}

interface AxeViolation {
  id: string;
  impact?: string | null;
  nodes: AxeNode[];
}

interface AxeResults {
  violations: AxeViolation[];
}

interface AxeLike {
  run(context: unknown, options: unknown): Promise<AxeResults>;
}

const axe = createRequire(
  createRequire(import.meta.url).resolve('@axe-core/playwright'),
)('axe-core') as AxeLike;

/** Нарушения `button-name` на всей странице: тост порталится в viewport. */
async function buttonNameViolations() {
  const results = await axe.run(document, {
    runOnly: { type: 'rule', values: ['button-name'] },
  });
  return results.violations.map((violation) => ({
    id: violation.id,
    targets: violation.nodes.map((node) => node.target),
  }));
}

/** Рендерит `Toaster` в нужной локали и открывает тост с заданным заголовком. */
function renderToast(language: 'en' | 'ru', title: string) {
  const messages = language === 'en' ? enTranslations : ruTranslations;
  render(
    createElement(
      LanguageProvider,
      withChildren(
        { initialLanguage: language, initialMessages: messages },
        createElement(Toaster),
      ),
    ),
  );
  act(() => {
    toast({ title, description: 'Scene updated', duration: 60_000 });
  });
}

afterEach(() => {
  cleanup();
});

describe('ToastClose: доступное имя при видимом тосте', () => {
  it('EN: кнопка «Close», X скрыт, axe button-name не срабатывает', async () => {
    renderToast('en', 'Saved');
    expect(await screen.findByText('Saved')).toBeVisible();
    expect(await buttonNameViolations()).toEqual([]);

    const close = await screen.findByRole('button', { name: 'Close' });
    expect(close).toHaveAttribute('aria-label', 'Close');
    expect(close.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('RU: кнопка «Закрыть», axe button-name не срабатывает', async () => {
    renderToast('ru', 'Сохранено');
    expect(await screen.findByText('Сохранено')).toBeVisible();
    expect(await buttonNameViolations()).toEqual([]);

    const close = await screen.findByRole('button', { name: 'Закрыть' });
    expect(close).toHaveAttribute('aria-label', 'Закрыть');
    expect(close.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
