import { defineConfig, devices } from '@playwright/test';

import baseConfig from './playwright.config';

const engines = ['webkit', 'firefox'] as const;
const { defaultBrowserType: _iphoneBrowserType, ...iphone } =
  devices['iPhone 16'];

/**
 * Функциональный smoke движков вне Chromium: WebKit (Safari) и Firefox (Gecko).
 *
 * Конфиг сознательно отдельный: основные эталоны сняты в Chromium, и
 * добавлять эти браузеры к проектам playwright.config.ts нельзя без
 * отдельного набора PNG. Проекты называются desktop-webkit,
 * desktop-firefox и mobile-webkit, поэтому их скриншоты (если появятся) не
 * смешаются с desktop-эталонами. Пока сюда подключён только функциональный
 * basic-pages.spec.ts — он не делает снимков и проверяет поведение.
 *
 * Запускать через `npm run test:webkit`, `npm run test:webkit:mobile`,
 * `npm run test:firefox` или `npm run test:engines`. WebKit на временном
 * HTTP-стенде не отправляет Secure-cookie, поэтому WebKit-команды и
 * test:engines передают --insecure-cookies. Firefox, как и Chromium,
 * принимает Secure-cookie на 127.0.0.1: test:firefox остаётся в
 * production-режиме cookie.
 */
export default defineConfig({
  ...baseConfig,
  projects: [
    ...engines.map((browserName) => ({
      name: `desktop-${browserName}`,
      testMatch: /basic-pages\.spec\.ts/,
      testIgnore: /tablet\.spec\.ts/,
      grepInvert: /@mobile/,
      use: {
        browserName,
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        isMobile: false,
        hasTouch: false,
      },
    })),
    {
      name: 'mobile-webkit',
      testMatch: /basic-pages\.spec\.ts/,
      testIgnore: /tablet\.spec\.ts/,
      grepInvert: /@desktop/,
      use: {
        ...iphone,
        browserName: 'webkit',
      },
    },
  ],
});
