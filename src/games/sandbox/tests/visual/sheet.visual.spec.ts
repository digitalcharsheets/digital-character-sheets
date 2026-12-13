import { expect, test } from '@playwright/test';

import {
  createCharacterViaApi,
  expectNoRawI18nKeys,
  expectThemeFont,
  openApp,
  openMobileSection,
  prepare,
  sandboxGameCharacterId,
  screenshotElement,
  screenshotPage,
  sheetPath,
} from '../../../../../tests/visual/helpers';
import sandboxFixture from '../fixtures/visual';

/**
 * Лист песочницы: эталон раскладки и мобильного рейла.
 *
 * Desktop снимает лист целиком и каждую секцию отдельно; mobile — ту же
 * секцию коллекции в чтении и правке, потому что она единственная имеет
 * drag-строки. Имена PNG задают матрицу `tests/visual.json`, поэтому они
 * записаны литералами: статический тест имён ищет именно строки `*.png`, а не
 * собранные шаблоном.
 *
 * В песочницу входят служебным админом: плагин в статусе `test` обычной роли
 * не виден, и его фикстура сеется только этому аккаунту.
 */
const READ_SECTIONS = [
  { id: 'info-section', png: 'sheet-sandbox-info-en.png' },
  { id: 'derived-section', png: 'sheet-sandbox-derived-en.png' },
  { id: 'collection-section', png: 'sheet-sandbox-collection-en.png' },
  { id: 'progression-section', png: 'sheet-sandbox-progression-en.png' },
  { id: 'conditions-section', png: 'sheet-sandbox-conditions-en.png' },
  { id: 'companion-section', png: 'sheet-sandbox-companion-en.png' },
  { id: 'notes-section', png: 'sheet-sandbox-notes-en.png' },
] as const;

const EDIT_SECTIONS = [
  {
    key: 'info',
    id: 'info-section',
    png: 'sheet-sandbox-edit-info-en.png',
  },
  {
    key: 'derived',
    id: 'derived-section',
    png: 'sheet-sandbox-edit-derived-en.png',
  },
  {
    key: 'collection',
    id: 'collection-section',
    png: 'sheet-sandbox-edit-collection-en.png',
  },
  {
    key: 'conditions',
    id: 'conditions-section',
    png: 'sheet-sandbox-edit-conditions-en.png',
  },
] as const;

test.describe('лист песочницы', { tag: '@plugin:sandbox' }, () => {
  test(
    'desktop: чтение (en)',
    { tag: ['@fast', '@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));

      await expect(
        page.getByRole('heading', { name: 'Mira Vale' }),
      ).toBeVisible();
      await expectNoRawI18nKeys(page, 'лист песочницы (en)');
      await expectThemeFont(page, 'DHForum');
      await screenshotPage(page, 'sheet-sandbox-top-en.png');

      for (const section of READ_SECTIONS) {
        await screenshotElement(
          page.locator(`#${section.id}:visible`).first(),
          section.png,
        );
      }
    },
  );

  test(
    'desktop: чтение (ru)',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin', language: 'ru' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));

      await expectNoRawI18nKeys(page, 'лист песочницы (ru)');
      await screenshotPage(page, 'sheet-sandbox-top-ru.png');
    },
  );

  test(
    'desktop: правка секций (en)',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));

      for (const section of EDIT_SECTIONS) {
        await page.getByTestId(`sandbox-${section.key}-edit`).click();
        await screenshotElement(
          page.locator(`#${section.id}:visible`).first(),
          section.png,
        );
      }
    },
  );

  test(
    'desktop: правка коллекции (ru)',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin', language: 'ru' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));

      await page.getByTestId('sandbox-collection-edit').click();
      await screenshotElement(
        page.locator('#collection-section:visible').first(),
        'sheet-sandbox-edit-collection-ru.png',
      );
    },
  );

  test(
    'desktop: перестановка предметов сохраняется',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin' });
      // Свой лист: аккаунт песочницы общий для всех проектов, и перестановка
      // на посеянном листе меняла порядок в мобильном скриншоте.
      const reorderId = await createCharacterViaApi(page, {
        ...sandboxFixture,
        name: `Reorder ${Date.now().toString(36)}`,
      });
      await openApp(page, sheetPath(reorderId));

      const firstBefore = await page
        .locator('[data-testid="sandbox-item-list"] li')
        .first()
        .innerText();

      await page.getByTestId('sandbox-collection-edit').click();
      const rows = page.locator('#collection-section [data-sortable-id]');
      await expect(rows).toHaveCount(4);
      // Клавиатурный drag (dnd-kit): он не зависит от геометрии и не
      // флакует при скролле, в отличие от mouse.move по центрам строк.
      const handle = page.getByTestId('reorder-handle').first();
      await handle.focus();
      await page.keyboard.press('Space');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(150);
      // PUT может уйти и на drop (автосейв секции), и по кнопке сохранения:
      // ждём ответ, зарегистрировав ожидание до обоих действий.
      const saved = page.waitForResponse(
        (response) =>
          response.url().includes('/api/characters/') &&
          response.request().method() === 'PUT',
        { timeout: 15000 },
      );
      await page.keyboard.press('Space');
      await page.getByTestId('sandbox-collection-save').click();
      expect((await saved).ok()).toBe(true);
      await page.reload();

      const firstAfter = await page
        .locator('[data-testid="sandbox-item-list"] li')
        .first()
        .innerText();
      expect(firstAfter).not.toBe(firstBefore);
      expect(firstAfter).toContain('Rations');
    },
  );

  test(
    'tablet: полоса 768–1299',
    { tag: ['@tablet'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));
      await screenshotPage(page, 'sheet-sandbox-tablet-en.png');
    },
  );

  test(
    'mobile: коллекция в чтении и правке',
    { tag: ['@mobile'] },
    async ({ page, context }) => {
      await prepare(context, { account: 'sandboxAdmin' });
      await openApp(page, sheetPath(sandboxGameCharacterId('sandbox')));

      await openMobileSection(page, 'Items', 'collection-section');
      await screenshotElement(
        page.locator('#collection-section:visible').first(),
        'sheet-sandbox-mobile-collection-en.png',
      );

      await page.getByTestId('sandbox-collection-edit').click();
      await screenshotElement(
        page.locator('#collection-section:visible').first(),
        'sheet-sandbox-mobile-edit-collection-en.png',
      );
    },
  );
});
