import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { firstSystemId, openApp, prepare, registerAccount } from './helpers';

/**
 * Импорт: ошибки приходят из парсера машинным reason-кодом, а текст — из
 * словаря. Проверяем оба языка, чтобы `result.error` (русская диагностика)
 * не просачивался в английский интерфейс.
 *
 * Экспорт 5.0 — единственный принимаемый формат: старые конверты (4.1,
 * прежнее имя приложения) отклоняются с просьбой переэкспортировать данные.
 */

const APP_NAME = 'Digital Character Sheets';
const OLD_APP_NAME = 'DigitalCharsheets-qwen';
const EXPORT_DATE = '2026-01-01T00:00:00.000Z';

/** Невалидный/старый конверт: персонаж не важен, отказ происходит до него. */
function legacyEnvelope(overrides: {
  appName?: string;
  version?: string;
  character?: Record<string, unknown>;
}) {
  return {
    metadata: {
      appName: overrides.appName ?? APP_NAME,
      format: 'dcs-export',
      version: overrides.version ?? '4.1',
      kind: 'character',
      exportDate: EXPORT_DATE,
      characterCount: 1,
    },
    character: overrides.character ?? { systemId: 'probe', name: 'Old Hero' },
  };
}

type ImportAccount = 'canonical' | 'worker' | 'tables' | 'empty';

async function openImportDialog(
  page: Page,
  context: BrowserContext,
  language: 'en' | 'ru',
  account: ImportAccount,
): Promise<void> {
  // Импорт ограничен 5 запросами в минуту на IP+uid: серия отказных конвертов
  // на одном аккаунте упиралась бы в 429 вместо ожидаемой ошибки формата,
  // поэтому сценарии разведены по разным аккаунтам.
  await prepare(context, { account, language });
  await openApp(page, '/');
  // У пустого аккаунта сначала показывается первый вход — закрываем его.
  const welcome = page.getByTestId('welcome-dismiss');
  if (await welcome.isVisible().catch(() => false)) {
    await welcome.click();
  }
  await page
    .getByRole('button', { name: /Import Character|Импорт персонажа/ })
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

async function uploadFile(
  page: Page,
  name: string,
  payload: unknown,
): Promise<void> {
  await page
    .getByRole('dialog')
    .locator('input[type="file"]')
    .setInputFiles({
      name,
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(payload)),
    });
}

/**
 * Временный аккаунт для успешного импорта: canonical остаётся пустым, иначе
 * его листы изменили бы снимки дашборда и «пустых» страниц. Вход — cookie
 * регистрации плюс снимок пользователя в localStorage: язык сценария задан
 * `prepare`, а UI входа на русском имеет другие подписи.
 */
async function registerImportAccount(
  page: Page,
  context: BrowserContext,
  language: 'en' | 'ru',
): Promise<void> {
  await prepare(context, { authenticated: false, language });
  await registerAccount(page, 'import-50', 'Import Five');
  const session = await page.request.get('/api/auth/session');
  expect(session.status(), 'сессия после регистрации').toBe(200);
  const { user } = (await session.json()) as { user: Record<string, unknown> };
  await context.addInitScript((storedUser) => {
    try {
      localStorage.setItem(
        'digital_charsheets_user',
        JSON.stringify(storedUser),
      );
    } catch {
      /* localStorage может быть недоступен до навигации — не критично */
    }
  }, user);
}

test.describe('импорт: переводы ошибок', () => {
  for (const [lang, expected] of [
    ['en', 'Unrecognized file: expected a Digital Character Sheets export.'],
    ['ru', 'Неизвестный файл: ожидался экспорт Digital Character Sheets.'],
  ] as const) {
    test(`неизвестный формат (${lang})`, async ({ page, context }) => {
      await openImportDialog(
        page,
        context,
        lang,
        lang === 'en' ? 'canonical' : 'worker',
      );
      await uploadFile(page, 'bad.json', []);

      await expect(
        page.getByRole('dialog').getByText(expected, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('dialog').getByText(/io\.importError/),
      ).toHaveCount(0);
    });
  }

  for (const [lang, expected] of [
    [
      'en',
      'This file was created by an older version of Digital Character Sheets; importing such files is not supported. Re-export your data with the current app version.',
    ],
    [
      'ru',
      'Файл создан прежней версией Digital Character Sheets; импорт таких файлов не поддерживается. Переэкспортируйте данные текущей версией приложения.',
    ],
  ] as const) {
    test(`старый экспорт: прежнее имя приложения (${lang})`, async ({
      page,
      context,
    }) => {
      await openImportDialog(
        page,
        context,
        lang,
        lang === 'en' ? 'tables' : 'empty',
      );
      await uploadFile(
        page,
        'legacy-app-4.1.json',
        legacyEnvelope({ appName: OLD_APP_NAME, version: '4.1' }),
      );

      await expect(
        page.getByRole('dialog').getByText(expected, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('dialog').getByText(/io\.importError/),
      ).toHaveCount(0);
    });
  }

  for (const [lang, expected] of [
    [
      'en',
      'Unsupported format version: only 5.x files can be imported. Re-export your data with the current app version.',
    ],
    [
      'ru',
      'Неподдерживаемая версия формата: импортируются только файлы 5.x. Переэкспортируйте данные текущей версией приложения.',
    ],
  ] as const) {
    test(`старый экспорт: версия 4.1 (${lang})`, async ({ page, context }) => {
      await openImportDialog(
        page,
        context,
        lang,
        lang === 'en' ? 'canonical' : 'worker',
      );
      await uploadFile(
        page,
        'unsupported-version-4.1.json',
        legacyEnvelope({ version: '4.1' }),
      );

      await expect(
        page.getByRole('dialog').getByText(expected, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('dialog').getByText(/io\.importError/),
      ).toHaveCount(0);
    });
  }

  test('невалидный персонаж 5.0: текст из словаря, без русской диагностики (en)', async ({
    page,
    context,
  }) => {
    await openImportDialog(page, context, 'en', 'tables');
    await uploadFile(
      page,
      'invalid.json',
      legacyEnvelope({
        version: '5.0',
        character: { systemId: 'probe', name: '' },
      }),
    );

    await expect(
      page
        .getByRole('dialog')
        .getByText('The character data is invalid or incomplete.'),
    ).toBeVisible();
    await expect(page.getByRole('dialog').getByText(/Персонаж/)).toHaveCount(0);
  });
});

test.describe('импорт: успех экспорта 5.0', () => {
  for (const [lang, summary, importButton] of [
    ['en', 'Imported: 1 characters, 0 tables.', /Import Character/],
    ['ru', 'Импортировано: персонажей — 1, столов — 0.', /Импорт персонажа/],
  ] as const) {
    test(`валидный конверт 5.0 создаёт лист (${lang})`, async ({
      page,
      context,
    }) => {
      await registerImportAccount(page, context, lang);
      const systemId = await firstSystemId(page);
      const created = await page.request.post('/api/characters', {
        data: { systemId, name: 'Imported Five' },
      });
      expect(created.status(), 'создание исходного листа').toBe(201);
      const character = (await created.json()) as Record<string, unknown>;
      // `userId`/`rev` и прочие служебные поля парсер отбрасывает сам;
      // `systemId`, `schemaVersion` и `id` допустимы в конверте 5.0.
      await openApp(page, '/');
      await page.getByRole('button', { name: importButton }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await uploadFile(page, 'character-5.0.json', {
        metadata: {
          appName: APP_NAME,
          format: 'dcs-export',
          version: '5.0',
          kind: 'character',
          exportDate: EXPORT_DATE,
          characterCount: 1,
        },
        character,
      });

      await expect(dialog.getByText(summary, { exact: true })).toBeVisible({
        timeout: 15_000,
      });
      await page.waitForURL(/\/character\/[^/]+$/, { timeout: 30_000 });

      const list = await page.request.get('/api/characters');
      expect(list.status(), 'список листов после импорта').toBe(200);
      const characters = (await list.json()) as Array<{ name?: string }>;
      expect(characters, 'исходный лист и импортированная копия').toHaveLength(
        2,
      );
      expect(characters.some((item) => item.name === 'Imported Five')).toBe(
        true,
      );
    });
  }
});
