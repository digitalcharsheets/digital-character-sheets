import { defineConfig } from '@playwright/test';

/**
 * Конфигурация демо-записи Digital Character Sheets.
 *
 * Запускается не напрямую, а через `npm run demo` (`scripts/demo.sh`): скрипт
 * собирает приложение, поднимает production-сервер с временным `DCS_DATA_DIR`,
 * кладёт в окружение `DCS_DEMO_BASE_URL` и запускает этот конфиг.
 *
 * В отличие от визуального конфига здесь не сравниваются эталоны и не
 * запускаются проекты ширин: сценарий сам создаёт контексты GM, игроков и ТВ
 * и записывает их видео. `video` в `use` выключен — запись включается только
 * у явно созданных контекстов, чтобы не плодить пустые файлы.
 */
export default defineConfig({
  testDir: './tests/demo',
  globalSetup: './tests/demo/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 5 * 60_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  outputDir: 'test-results/demo',
  use: {
    baseURL: process.env.DCS_DEMO_BASE_URL || 'http://127.0.0.1:3000',
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'light',
    actionTimeout: 20_000,
    navigationTimeout: 45_000,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
});
