import { expect, test } from '@playwright/test';

import { seedScratchParty } from './editor-helpers';
import { openApp } from './helpers';

/**
 * Живой SSE стола в настоящем браузере: один `/events` на вкладку, никаких
 * 4-секундных GET, внешнее переименование приходит через `changed`, скрытая
 * вкладка закрывает поток, а возврат открывает его заново и просит снапшот.
 * Без скриншотов: раскладка и локализация не меняются.
 */
const RESOURCES = (base: string) =>
  new Set([
    base,
    `${base}/characters`,
    `${base}/journal`,
    `${base}/display`,
    `${base}/scenes/visible`,
  ]);

function resourceGets(paths: string[], base: string): string[] {
  const allowed = RESOURCES(base);
  return paths.filter((path) => allowed.has(path));
}

test.describe('табличный SSE', () => {
  test(
    'desktop: поток один, опросов нет, changed и скрытая вкладка работают',
    { tag: ['@desktop'] },
    async ({ page, context }) => {
      const scratch = await seedScratchParty(page, context, {
        name: 'Live SSE scratch',
      });
      const base = `/api/parties/${scratch.partyId}`;
      const paths: string[] = [];
      const events: string[] = [];
      page.on('request', (request) => {
        const url = new URL(request.url());
        paths.push(url.pathname);
        if (url.pathname === `${base}/events`) events.push(url.pathname);
      });

      await openApp(page, `/tables/${scratch.partyId}`);
      await expect(
        page.getByRole('heading', { name: 'Live SSE scratch', level: 1 }),
      ).toBeVisible();
      await expect(page.getByTestId('display-link-box')).toBeVisible();
      await expect
        .poll(() => resourceGets(paths, base).length)
        .toBeGreaterThanOrEqual(4);
      await expect.poll(() => events.length).toBeGreaterThan(0);
      await page.waitForTimeout(500);
      paths.length = 0;

      await page.waitForTimeout(5_000);
      expect(resourceGets(paths, base)).toEqual([]);

      const detailResponse = await page.request.get(base);
      expect(detailResponse.ok()).toBe(true);
      const detail = (await detailResponse.json()) as {
        party: { rev: number };
      };
      const nextName = 'Live SSE renamed';
      const patch = await page.request.patch(base, {
        data: { name: nextName },
        headers: { 'If-Match': `"${detail.party.rev}"` },
      });
      expect(patch.status()).toBe(200);
      await expect(
        page.getByRole('heading', { name: nextName, level: 1 }),
      ).toBeVisible();
      expect(resourceGets(paths, base).length).toBeGreaterThan(0);

      paths.length = 0;
      const beforeHidden = events.length;
      await page.evaluate(() => {
        const holder = window as unknown as {
          __dcsVisibility: DocumentVisibilityState;
        };
        holder.__dcsVisibility = 'hidden';
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => holder.__dcsVisibility,
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForTimeout(5_000);
      expect(resourceGets(paths, base)).toEqual([]);

      await page.evaluate(() => {
        const holder = window as unknown as {
          __dcsVisibility: DocumentVisibilityState;
        };
        holder.__dcsVisibility = 'visible';
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect
        .poll(() => events.length, { timeout: 10_000 })
        .toBeGreaterThan(beforeHidden);
      await expect
        .poll(() => resourceGets(paths, base).length, { timeout: 10_000 })
        .toBeGreaterThan(0);
    },
  );
});
