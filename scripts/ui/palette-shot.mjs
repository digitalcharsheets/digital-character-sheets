/**
 * ─── LANDMARK: UI PALETTE SHOT ─────────────────────────────────────────────
 * Пересобирает `public/ui/theme-palette.png` из `theme-palette.html` — того
 * же файла, который отдаётся по `/ui/theme-palette.html`. Доска живёт в двух
 * видах (HTML для браузера и PNG для docs/README), и раньше PNG обновляли
 * руками: картинка отставала от таблицы токенов.
 *
 * Скриншот снимается с `file://`, без dev-сервера: доска статическая, а
 * приложение для неё не нужно. Ширина 1440 и DPR 1.5 дают 2160 px — размер
 * прежнего эталона, поэтому ссылки в docs остаются предсказуемыми.
 *
 * Запуск: npm run ui:palette
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const htmlPath = path.join(root, 'public/ui/theme-palette.html');
const pngPath = path.join(root, 'public/ui/theme-palette.png');

// В репозитории браузеры лежат рядом, а не в ~/.cache/ms-playwright (см.
// scripts/visual.sh). Ставим путь до импорта Playwright: он читает
// переменную при загрузке модуля.
const localBrowsers = path.join(root, '.playwright-browsers');
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(localBrowsers)) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = localBrowsers;
}

const { chromium } = await import('@playwright/test');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1.5,
  });
  await page.goto(`file://${htmlPath}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: pngPath, fullPage: true });
  console.log(`palette: ${path.relative(root, pngPath)} обновлён`);
} finally {
  await browser.close();
}
