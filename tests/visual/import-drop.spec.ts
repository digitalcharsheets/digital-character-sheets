import { expect, test, type Locator, type Page } from '@playwright/test';

import { dismissWelcome, openApp, prepare } from './helpers';

/**
 * ─── LANDMARK: IMPORT BY DROP ──────────────────────────────────────────────
 * JSON-экспорт можно не только выбрать в диалоге, но и перетащить: на плитку
 * «Импорт персонажа» на дашборде (она сразу открывает диалог) или в область
 * выбора внутри открытого диалога. Файл читает тот же обработчик, что и
 * выбранный кликом, поэтому достаточно проверить, что дроп доходит до
 * парсера и показывает локализованную ошибку формата.
 *
 * Данные намеренно невалидные: фикстура аккаунта общая, лишних листов
 * тест создавать не должен.
 */

/** DataTransfer с одним файлом: нативного drag&drop файлов у Playwright нет. */
async function dropFile(
  page: Page,
  target: Locator,
  name: string,
  content: string,
  type = 'application/json',
): Promise<void> {
  const dataTransfer = await page.evaluateHandle(
    ({ name, content, type }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([content], name, { type }));
      return transfer;
    },
    { name, content, type },
  );
  await target.dispatchEvent('drop', { dataTransfer });
  await dataTransfer.dispose();
}

const BAD_FORMAT =
  'Unrecognized file: expected a Digital Character Sheets export.';

test.describe('импорт персонажа перетаскиванием', { tag: '@desktop' }, () => {
  test(
    'файл, брошенный на плитку, открывает диалог и импорт',
    { tag: '@fast' },
    async ({ page, context }) => {
      await prepare(context, { account: 'canonical', language: 'en' });
      await openApp(page, '/');

      // Canonical пуст: главная — экран первого входа, плитки импорта там нет.
      await dismissWelcome(page);

      await dropFile(page, page.getByTestId('import-tile'), 'bad.json', '[]');

      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(BAD_FORMAT, { exact: true })).toBeVisible();
    },
  );

  test('файл можно бросить в область выбора в диалоге', async ({
    page,
    context,
  }) => {
    await prepare(context, { account: 'canonical', language: 'en' });
    await openApp(page, '/');
    await dismissWelcome(page);
    await page.getByRole('button', { name: /Import Character/i }).click();

    const dialog = page.getByRole('dialog');
    const dropZone = dialog.getByTestId('import-file-label');

    await dropFile(page, dropZone, 'bad.json', '[]');
    await expect(dialog.getByText(BAD_FORMAT, { exact: true })).toBeVisible();

    // Не-JSON отбрасывается до чтения: подсказка формата та же, но имя
    // файла уже другое — значит второй дроп действительно обработан.
    await dropFile(page, dropZone, 'notes.txt', 'not json', 'text/plain');
    await expect(dialog.getByText(BAD_FORMAT, { exact: true })).toBeVisible();
    await expect(dialog.getByText(/notes\.txt/)).toBeVisible();
  });
});
