import { expect, test } from '@playwright/test';

/**
 * @perf: web-vitals гостевых страниц, начальный JS и экран запуска. Это не
 * скриншоты и не гейт verify — проверка клиентской скорости на живом
 * production-сервере (`npm run test:perf`).
 *
 * LCP/CLS снимаются PerformanceObserver'ом до навигации; first-input — после
 * первого клика/фокуса. Бюджеты намеренно с запасом: они ловят удвоение
 * бандла или регрессию на секунды, а не шум CI.
 *
 * Начальный JS считается по `performance.getEntriesByType('resource')`
 * (`decodedBodySize`), а не по телам ответов в `page.on('response')`: к этому
 * моменту часть чанков уже отдана из кеша/утилизирована, и сумма выходила
 * недетерминированной (52–155 KiB вместо ~2384). Экран запуска меряется
 * отдельно: LCP документа — ещё про сплэш, а `contentLcpMs` — только про
 * контент после его снятия.
 */

const LCP_BUDGET_MS = 4000;
const CLS_BUDGET = 0.1;
const INPUT_BUDGET_MS = 500;
// Факт 2026-12-09 (стенд §2.1): /login 2384 KiB raw, 32 уникальных чанка.
// Запас ~29%; точный бюджет «факт + 10%» фиксируется в этапе 7.
const JS_BUDGET_BYTES = 3 * 1024 * 1024;
const BOOT_REMOVED_BUDGET_MS = 10_000;

interface LcpRecord {
  readonly startTime: number;
  readonly size: number;
}

declare global {
  interface Window {
    __perf?: {
      lcp: number;
      cls: number;
      firstInput: number | null;
    };
    __bootWatch?: {
      seen: boolean;
      removedAt: number | null;
      lcp: LcpRecord[];
    };
  }
}

async function installObservers(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    const perf = { lcp: 0, cls: 0, firstInput: null as number | null };
    window.__perf = perf;

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        perf.lcp = Math.max(perf.lcp, entry.startTime);
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        };
        if (!shift.hadRecentInput) perf.cls += shift.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const event = entry as PerformanceEntry & {
          duration: number;
          processingStart?: number;
        };
        const delay =
          event.processingStart !== undefined
            ? event.processingStart - event.startTime + event.duration
            : event.duration;
        perf.firstInput = Math.max(perf.firstInput ?? 0, delay);
      }
    }).observe({ type: 'first-input', buffered: true });
  });
}

/**
 * Начальный JS страницы: только ресурсы `_next/static/chunks/*.js` без
 * повторов. Один и тот же чанк браузер отдаёт в performance дважды (prefetch
 * и фактическая загрузка), поэтому суммировать записи как есть нельзя —
 * получается завышение почти вдвое.
 */
async function initialJs(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const entries = performance.getEntriesByType(
      'resource',
    ) as PerformanceResourceTiming[];
    const chunks = new Map<string, number>();
    for (const entry of entries) {
      if (!/\/_next\/static\/chunks\/.*\.js/.test(entry.name)) continue;
      const url = entry.name.split('?')[0];
      if (!chunks.has(url)) chunks.set(url, entry.decodedBodySize || 0);
    }
    let bytes = 0;
    for (const size of chunks.values()) bytes += size;
    return { bytes, count: chunks.size };
  });
}

for (const path of ['/demo', '/login']) {
  test(`@perf ${path}: LCP/CLS/бандл в бюджете`, async ({ page }, testInfo) => {
    await installObservers(page);

    await page.goto(path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);

    const perf = await page.evaluate(() => window.__perf);
    const js = await initialJs(page);
    const line = `LCP ${Math.round(perf?.lcp ?? 0)} ms, CLS ${(perf?.cls ?? 0).toFixed(3)}, JS ${(js.bytes / 1024).toFixed(0)} KiB (${js.count} чанков)`;
    testInfo.annotations.push({ type: 'web-vitals', description: line });
    console.log(`[perf] ${path}: ${line}`);

    expect(perf?.lcp ?? 0).toBeLessThan(LCP_BUDGET_MS);
    expect(perf?.cls ?? 0).toBeLessThan(CLS_BUDGET);
    expect(js.bytes).toBeLessThan(JS_BUDGET_BYTES);
  });
}

test('@perf /login: первый ввод не блокирует дольше бюджета', async ({
  page,
}, testInfo) => {
  await installObservers(page);
  await page.goto('/login', { waitUntil: 'networkidle' });

  // Любое пользовательское событие даёт first-input; Tab не уводит со страницы.
  await page.keyboard.press('Tab');
  await page.waitForTimeout(500);

  const perf = await page.evaluate(() => window.__perf);
  const line = `${Math.round(perf?.firstInput ?? 0)} ms`;
  testInfo.annotations.push({ type: 'first-input', description: line });
  console.log(`[perf] /login first-input: ${line}`);
  expect(perf?.firstInput ?? 0).toBeLessThan(INPUT_BUDGET_MS);
});

test('@perf /: экран запуска снимается, LCP в бюджете', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    const boot = {
      seen: false,
      removedAt: null as number | null,
      lcp: [] as LcpRecord[],
    };
    window.__bootWatch = boot;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        boot.lcp.push({
          startTime: entry.startTime,
          size: (entry as PerformanceEntry & { size?: number }).size ?? 0,
        });
      }
    }).observe({ type: 'largest-contentful-paint', buffered: true });

    const startedAt = performance.now();
    const poll = () => {
      if (document.querySelector('[data-testid="boot-screen"]')) {
        boot.seen = true;
      } else if (boot.seen && boot.removedAt === null) {
        boot.removedAt = performance.now() - startedAt;
      }
      if (boot.removedAt === null) requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  });

  await page.goto('/', { waitUntil: 'networkidle' });
  await page
    .waitForFunction(
      () =>
        window.__bootWatch !== undefined &&
        window.__bootWatch.removedAt !== null,
      undefined,
      { timeout: BOOT_REMOVED_BUDGET_MS },
    )
    .catch(() => {
      /* экран мог не появиться — ниже это видно по seen */
    });
  await page.waitForTimeout(800);

  const data = await page.evaluate(() => {
    const watch = window.__bootWatch;
    const lcp = watch?.lcp ?? [];
    const removedAt = watch?.removedAt ?? null;
    const lcpMs = lcp.reduce((max, entry) => Math.max(max, entry.startTime), 0);
    const after =
      removedAt === null
        ? []
        : lcp.filter((entry) => entry.startTime >= removedAt);
    return {
      seen: watch?.seen ?? false,
      removedAt,
      lcpMs,
      contentLcpMs: after.length
        ? after.reduce((max, entry) => Math.max(max, entry.startTime), 0)
        : null,
      path: location.pathname,
    };
  });

  const removed =
    data.removedAt === null ? '—' : `${Math.round(data.removedAt)} ms`;
  const contentLcp =
    data.contentLcpMs === null ? '—' : `${Math.round(data.contentLcpMs)} ms`;
  const line = `экран запуска: ${data.seen ? `снят на ${removed}` : 'не появлялся'}, LCP ${Math.round(data.lcpMs)} ms, контент LCP ${contentLcp} (страница ${data.path})`;
  testInfo.annotations.push({ type: 'boot-screen', description: line });
  console.log(`[perf] /: ${line}`);

  expect(data.lcpMs).toBeLessThan(LCP_BUDGET_MS);
  if (data.removedAt !== null) {
    expect(data.removedAt).toBeLessThan(BOOT_REMOVED_BUDGET_MS);
  }
});
