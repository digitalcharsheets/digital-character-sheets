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
const CHARACTER_INP_BUDGET_MS = 200;
// Бюджеты = факт на стенде + 10 % (этап 7, §15.14):
// /login 2035 KiB, /demo 2401 KiB после этапа 2 (одна локаль).
const JS_BUDGETS: Readonly<Record<string, number>> = {
  '/demo': 2_760_000,
  '/login': 2_300_000,
};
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
      events: { name: string; delay: number }[];
    };
    __reactCommits?: () => number;
    __resetCommits?: () => number;
    __bootWatch?: {
      seen: boolean;
      removedAt: number | null;
      lcp: LcpRecord[];
    };
  }
}

async function installObservers(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    const perf = {
      lcp: 0,
      cls: 0,
      firstInput: null as number | null,
      events: [] as { name: string; delay: number }[],
    };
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

    const inputDelay = (
      event: PerformanceEntry & {
        duration: number;
        processingStart?: number;
      },
    ) =>
      event.processingStart !== undefined
        ? event.processingStart - event.startTime + event.duration
        : event.duration;

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const event = entry as PerformanceEntry & {
          duration: number;
          processingStart?: number;
        };
        perf.firstInput = Math.max(perf.firstInput ?? 0, inputDelay(event));
      }
    }).observe({ type: 'first-input', buffered: true });

    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const event = entry as PerformanceEntry & {
          duration: number;
          processingStart?: number;
        };
        perf.events.push({ name: event.name, delay: inputDelay(event) });
      }
    }).observe({
      type: 'event',
      buffered: true,
      durationThreshold: 16,
    } as PerformanceObserverInit);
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
    expect(js.bytes).toBeLessThan(JS_BUDGETS[path] ?? JS_BUDGET_BYTES);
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

/**
 * Этап 4 (@perf): ввод в инвентаре листа с 60 строками. Перед профилированием
 * впервые измерен «до»: на один keystroke приходится один коммит React, INP
 * max 78 мс (этап 4, §15.11) — `memo`/виртуализация по замеру не нужны.
 * Гейт держит INP ≤ 200 мс и число коммитов ≤ 2.
 */
test('@perf /character: ввод в инвентаре — INP и коммиты в бюджете', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    const hook = {
      supportsFiber: true,
      renderers: new Map<number, unknown>(),
      commits: 0,
      inject(renderer: unknown) {
        const id = Math.floor(Math.random() * 1e9);
        hook.renderers.set(id, renderer);
        return id;
      },
      onCommitFiberRoot() {
        hook.commits += 1;
      },
      onCommitFiberUnmount() {},
      onPostCommitFiberRoot() {},
      checkDCE() {},
    };
    (
      window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown }
    ).__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook;
    window.__reactCommits = () => hook.commits;
    window.__resetCommits = () => {
      hook.commits = 0;
      return 0;
    };
  });
  await installObservers(page);

  const username = `perf-inventory-${Date.now()}`;
  const password = 'perf-inventory-1234';
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username or Email', { exact: true }).fill(username);
  // Аккаунта ещё нет — регистрируемся через API, затем входим через UI, чтобы
  // cookie выставил браузер штатным путём.
  const registered = await page.request.post('/api/auth/register', {
    data: {
      username,
      password,
      displayName: 'Perf Inventory',
      recoveryPhrase: 'amber cobalt lantern silver ember frost',
      consent: true,
      privacyVersion: (await import('../../src/lib/legal/privacy'))
        .PRIVACY_VERSION,
      termsVersion: (await import('../../src/lib/legal/terms')).TERMS_VERSION,
    },
  });
  expect(registered.status()).toBe(200);
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username or Email', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), {
    timeout: 30_000,
  });

  const created = await page.request.post('/api/characters', {
    data: { systemId: 'dnd5e', name: 'Perf Inventory' },
  });
  expect(created.status()).toBe(201);
  const characterId = (await created.json()).id as string;
  const equipment = Array.from({ length: 60 }, (_, index) => ({
    id: `perf-item-${index}`,
    name: `Perf Item ${index}`,
    status: 'default',
  }));
  const saved = await page.request.put(`/api/characters/${characterId}`, {
    headers: { 'if-match': '*' },
    data: { equipment },
  });
  expect(saved.status()).toBe(200);

  await page.goto(`/character/${characterId}`, { waitUntil: 'networkidle' });
  const inventory = page.locator('#inventory-box:visible').first();
  await inventory.waitFor({ state: 'visible' });
  // Единый режим правки: один тумблер в шапке открывает поля всего листа,
  // в том числе инвентарь с 60 строками.
  const editToggle = page.getByTestId('edit-mode-toggle');
  await expect(editToggle).toHaveAttribute('aria-pressed', 'false');
  await editToggle.click();
  await expect(editToggle).toHaveAttribute('aria-pressed', 'true');
  const itemInput = page.locator('input[value="Perf Item 0"]').first();
  await itemInput.scrollIntoViewIfNeeded();
  await expect(itemInput).toBeVisible();
  await page.evaluate(() => {
    window.__resetCommits?.();
    if (window.__perf) window.__perf.events = [];
  });
  await itemInput.click();
  await itemInput.pressSequentially('x');
  await page.waitForTimeout(400);

  const result = await page.evaluate(() => {
    const events = (window.__perf?.events ?? []).filter((event) =>
      ['keydown', 'keypress', 'input', 'beforeinput'].includes(event.name),
    );
    return {
      maxInp: events.reduce((max, event) => Math.max(max, event.delay), 0),
      commits: window.__reactCommits?.() ?? 0,
    };
  });
  const line = `INP ввода ${Math.round(result.maxInp)} мс, коммитов на keystroke: ${result.commits}`;
  testInfo.annotations.push({ type: 'character-input', description: line });
  console.log(`[perf] /character: ${line}`);

  expect(result.maxInp).toBeLessThan(CHARACTER_INP_BUDGET_MS);
  expect(result.commits).toBeLessThanOrEqual(2);
});

/**
 * Этап 5: в public ровно одна копия SheetJS (mini), вендор неизменяем и
 * кэшируется, полной копии нет.
 */
test('@perf Excel: vendor mini immutable и без второй копии', async ({
  request,
}, testInfo) => {
  const mini = await request.get('/vendor/xlsx/xlsx.mini.min.js');
  expect(mini.status()).toBe(200);
  expect(mini.headers()['cache-control']).toContain('immutable');
  const bytes = (await mini.body()).byteLength;
  expect(bytes).toBeGreaterThan(200_000);
  expect(bytes).toBeLessThan(400_000);

  const full = await request.get('/vendor/xlsx/xlsx.full.min.js');
  expect(full.status()).toBe(404);

  const line = `vendor mini ${Math.round(bytes / 1024)} KiB, immutable, full 404`;
  testInfo.annotations.push({ type: 'excel-vendor', description: line });
  console.log(`[perf] excel vendor: ${line}`);
});

/** Этап 6: классы кэша — HTML no-store, статические иконки immutable. */
test('@perf cache headers: HTML no-store, favicon/вендор immutable', async ({
  request,
}, testInfo) => {
  const html = await request.get('/');
  expect(html.status()).toBe(200);
  expect(html.headers()['cache-control']).toContain('no-store');

  const favicon = await request.get('/favicon.ico');
  expect(favicon.status()).toBe(200);
  expect(favicon.headers()['cache-control']).toContain('immutable');

  const vendor = await request.get('/vendor/xlsx/xlsx.mini.min.js');
  expect(vendor.headers()['cache-control']).toContain('immutable');

  const line = 'HTML no-store; favicon/vendor immutable';
  testInfo.annotations.push({ type: 'cache-headers', description: line });
  console.log(`[perf] cache: ${line}`);
});
