import { expect, test } from '@playwright/test';

import { translations } from '@/lib/i18n/translations';

import { openApp, prepare } from './helpers';

/**
 * ─── LANDMARK: RU RENDER GUARD ────────────────────────────────────────────
 * Тест «нет английских фраз» для русской локали. Словарные проверки
 * (`translations.test.ts`, `i18n-raw.spec.ts`) ловят сырые ключи и равные
 * en/ru значения, но не ловят английский текст, который приехал в RU-страницу
 * из другого слоя/локали. Здесь мы берём английские значения переведённых
 * ключей и убеждаемся, что ни одно из них не видно в тексте статических
 * страниц (вход, о проекте, политика, соглашение).
 *
 * Список фраз выводится из словаря, а не задан руками: правка текста не
 * требует правки теста. Отсеиваем то, что вправе совпадать с английским:
 * значения en === ru, строки с `{placeholder}`, короткие/однословные подписи,
 * многоточия переходных состояний и всё, что уже встречается в русских
 * значениях (имена продуктов вроде «Digital Character Sheets», бренды, API).
 */

const DOMAINS = new Set(['auth', 'common', 'docs', 'legal', 'shell']);

const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();

const RU_VALUES = Object.values(translations.ru).map(normalize);

const ENGLISH_PHRASES = [
  ...new Set(
    Object.entries(translations.en)
      .filter(([key, rawEn]) => {
        if (!DOMAINS.has(key.split('.')[0] ?? '')) return false;
        const en = normalize(rawEn);
        const ru = translations.ru[key];
        if (!ru || ru === rawEn) return false;
        if (!/[А-Яа-яЁё]/.test(ru)) return false;
        if (/[{}]/.test(en)) return false;
        // «Loading…», «Saving...» — переходные состояния, а не текст страницы.
        if (/[.…]$/.test(en)) return false;
        if (!/[A-Za-z]{2,}/.test(en)) return false;
        const words = en.split(' ').filter(Boolean);
        // Однословные подписи слишком легко совпадают с брендами и именами.
        if (words.length < 2 || en.length < 6) return false;
        return !RU_VALUES.some((value) => value.includes(en));
      })
      .map(([, en]) => normalize(en)),
  ),
].sort((a, b) => b.length - a.length);

const PAGES: [string, string][] = [
  ['/login', 'вход'],
  ['/about', 'о проекте'],
  ['/privacy', 'политика'],
  ['/terms', 'соглашение'],
];

test.describe(
  'русская локаль: текст и шрифты',
  { tag: ['@fast', '@desktop'] },
  () => {
    test('на ключевых страницах нет английских фраз из словаря', async ({
      page,
      context,
    }) => {
      await prepare(context, { language: 'ru', authenticated: false });

      for (const [url, label] of PAGES) {
        await openApp(page, url);
        await expect(page.locator('html')).toHaveAttribute('lang', 'ru');

        const text = normalize(await page.locator('body').innerText());
        expect(text.length, `${label}: пустой текст`).toBeGreaterThan(200);
        expect(/[А-Яа-яЁё]/.test(text), `${label}: нет русского текста`).toBe(
          true,
        );

        const leaked = ENGLISH_PHRASES.filter((phrase) =>
          text.includes(phrase),
        );
        expect(
          leaked.slice(0, 8),
          `${label}: английские строки в RU-тексте (${leaked.length})`,
        ).toEqual([]);
      }
    });

    test('хостовые Inter и Manrope отдают кириллицу на RU-странице', async ({
      page,
      context,
    }) => {
      await prepare(context, { language: 'ru', authenticated: false });
      await openApp(page, '/about');

      const fonts = await page.evaluate(async () => {
        await document.fonts.ready;
        const heading = document.querySelector('.font-headline');
        return {
          body: getComputedStyle(document.body).fontFamily,
          heading: heading ? getComputedStyle(heading).fontFamily : '',
          interCyrillic: document.fonts.check('16px "Inter"', 'Привет'),
          manropeCyrillic: document.fonts.check('600 16px "Manrope"', 'Привет'),
        };
      });

      expect(fonts.body, 'body использует Inter').toContain('Inter');
      expect(fonts.heading, 'заголовок использует Manrope').toContain(
        'Manrope',
      );
      expect(fonts.interCyrillic, 'Inter cyrillic subset загружен').toBe(true);
      expect(fonts.manropeCyrillic, 'Manrope cyrillic subset загружен').toBe(
        true,
      );
    });
  },
);
