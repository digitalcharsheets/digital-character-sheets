import fs from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import {
  createPerfShare,
  initialJs,
  PERF_EQUIPMENT,
  PERF_SHARE_NOTES,
  readBudgets,
  registerPerfUser,
  routeBudget,
  rscBytesFromHtml,
  seedPerfCharacter,
  signInPerfUser,
} from './perf-helpers';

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

const BUDGETS = readBudgets();
const LCP_BUDGET_MS = BUDGETS.web.vitals.lcpMs;
const CLS_BUDGET = BUDGETS.web.vitals.cls;
const INPUT_BUDGET_MS = BUDGETS.web.vitals.firstInputMs;
const CHARACTER_INP_BUDGET_MS = BUDGETS.web.character.inpMs;
const CHARACTER_COMMITS_MAX = BUDGETS.web.character.commitsMax;
const EXCEL_LONG_TASK_BUDGET_MS = BUDGETS.web.excel.longTaskMs;
const JS_BUDGETS: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(BUDGETS.web.routes).map(([route, entry]) => [
    route,
    entry.jsBudgetBytes,
  ]),
);
const BOOT_REMOVED_BUDGET_MS = BUDGETS.web.vitals.bootRemovedMs;
const VENDOR_MIN_BYTES = BUDGETS.web.vendor.miniMinBytes;
const VENDOR_MAX_BYTES = BUDGETS.web.vendor.miniMaxBytes;
const VENDOR_FULL_STATUS = BUDGETS.web.vendor.fullStatus;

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

for (const path of ['/demo', '/login']) {
  test(`@perf ${path}: LCP/CLS/бандл в бюджете`, async ({ page }, testInfo) => {
    await installObservers(page);

    await page.goto(path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);

    const perf = await page.evaluate(() => window.__perf);
    const js = await initialJs(page);
    const line = `LCP ${Math.round(perf?.lcp ?? 0)} ms, CLS ${(perf?.cls ?? 0).toFixed(3)}, JS ${js.bytes} B (${(js.bytes / 1024).toFixed(0)} KiB, ${js.count} чанков)`;
    testInfo.annotations.push({
      type: 'web-vitals',
      description: `${path}: ${line}`,
    });
    console.log(`[perf] ${path}: ${line}`);

    expect(perf?.lcp ?? 0).toBeLessThan(LCP_BUDGET_MS);
    expect(perf?.cls ?? 0).toBeLessThan(CLS_BUDGET);
    const jsBudget = JS_BUDGETS[path];
    expect(
      jsBudget,
      `нет бюджета JS для ${path} в perf/budgets.json`,
    ).toBeDefined();
    expect(js.bytes).toBeLessThan(jsBudget as number);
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
  expect(result.commits).toBeLessThanOrEqual(CHARACTER_COMMITS_MAX);
});

/**
 * Этап 2: JS-бюджет листа `/character/<id>` (dnd5e + 60 строк инвентаря).
 * Раньше бюджет был только у `/demo` и `/login`; лист грузит чанк плагина,
 * поэтому его бюджет фиксируется отдельно и читается из манифеста.
 */
test('@perf /character/<id>: начальный JS в бюджете', async ({
  page,
}, testInfo) => {
  const { username } = await registerPerfUser(page, 'perf-charjs');
  await signInPerfUser(page, username);
  const id = await seedPerfCharacter(page, {
    name: 'Perf Char JS',
    equipment: PERF_EQUIPMENT,
  });
  await page.goto(`/character/${id}`, { waitUntil: 'networkidle' });
  await page
    .locator('#inventory-box:visible')
    .first()
    .waitFor({ state: 'visible' });
  await page.waitForTimeout(800);
  const js = await initialJs(page);
  const budget = routeBudget(BUDGETS, '/character/<id>');
  const line = `JS ${js.bytes} B (${(js.bytes / 1024).toFixed(0)} KiB, ${js.count} чанков)`;
  testInfo.annotations.push({ type: 'character-js', description: line });
  console.log(`[perf] /character/<id>: ${line}`);
  expect(js.bytes).toBeLessThan(budget.jsBudgetBytes);
});

/**
 * Этап 2: гостевая страница `/share/<token>` — JS, HTML, RSC-поток и
 * `Cache-Control: no-store`, плюс запрет редактирования для гостя. Сидинг
 * идёт через `page.request`; после создания ссылки cookie владельца
 * очищаются, чтобы страница открывалась как у гостя.
 */
test('@perf /share/<token>: гостевая страница — JS/HTML/RSC/no-store и только чтение', async ({
  page,
  request,
}, testInfo) => {
  const { username } = await registerPerfUser(page, 'perf-share');
  await signInPerfUser(page, username);
  const id = await seedPerfCharacter(page, {
    name: 'Perf Share',
    equipment: PERF_EQUIPMENT,
    notes: PERF_SHARE_NOTES,
  });
  const token = await createPerfShare(page, id);
  await page.context().clearCookies();

  const htmlResponse = await request.get(`/share/${token}`);
  expect(htmlResponse.status()).toBe(200);
  const headers = htmlResponse.headers();
  expect(headers['cache-control'] ?? '').toContain('no-store');
  const html = await htmlResponse.text();
  const htmlBytes = Buffer.byteLength(html, 'utf8');
  const rscBytes = rscBytesFromHtml(html);

  await page.goto(`/share/${token}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const js = await initialJs(page);
  const budget = routeBudget(BUDGETS, '/share/<token>');
  const line = `JS ${js.bytes} B (${js.count} чанков), HTML ${htmlBytes} B, RSC ${rscBytes} B, cache no-store`;
  testInfo.annotations.push({ type: 'share-page', description: line });
  console.log(`[perf] /share/<token>: ${line}`);

  expect(js.bytes).toBeLessThan(budget.jsBudgetBytes);
  expect(htmlBytes).toBeLessThan(budget.htmlBudgetBytes as number);
  expect(rscBytes).toBeLessThan(budget.rscBudgetBytes as number);

  // Гость не редактирует: нет тумблера правки и редактируемых полей.
  // Read-only поля просмотра (например, заметка HP) допустимы и не считаются
  // редактором; проверяем именно возможность ввода.
  await expect(page.getByTestId('edit-mode-toggle')).toHaveCount(0);
  const editableFields = await page.evaluate(() => {
    const nodes = Array.from(
      document.querySelectorAll(
        'input, textarea, select, [contenteditable="true"]',
      ),
    );
    return nodes.filter((node) => {
      const element = node as HTMLElement;
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      const visible =
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none';
      if (!visible) return false;
      if (element instanceof HTMLSelectElement) {
        return !element.disabled;
      }
      if (
        element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement
      ) {
        return !element.readOnly && !element.disabled;
      }
      return element.getAttribute('contenteditable') === 'true';
    }).length;
  });
  expect(editableFields).toBe(0);
  // И сервер не принимает запись без сессии владельца.
  const guestWrite = await request.put(`/api/characters/${id}`, {
    headers: { 'if-match': '*' },
    data: { name: 'Guest hack' },
  });
  expect(guestWrite.status()).toBeGreaterThanOrEqual(400);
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
  expect(bytes).toBeGreaterThan(VENDOR_MIN_BYTES);
  expect(bytes).toBeLessThan(VENDOR_MAX_BYTES);

  const full = await request.get('/vendor/xlsx/xlsx.full.min.js');
  expect(full.status()).toBe(VENDOR_FULL_STATUS);

  const line = `vendor mini ${Math.round(bytes / 1024)} KiB, immutable, full 404`;
  testInfo.annotations.push({ type: 'excel-vendor', description: line });
  console.log(`[perf] excel vendor: ${line}`);
});

/**
 * Экспорт 60 строк: `XLSX.write` уходит в воркер, но сборка строк и переводы
 * остаются на главном потоке. Гейт ловит регрессию, когда эта работа (или
 * первый импорт модуля) блокирует кадр дольше бюджета: long task после клика
 * по кнопке Excel-экспорта.
 */
test('@perf Excel: экспорт 60 строк не блокирует главный поток дольше бюджета', async ({
  page,
}, testInfo) => {
  const { username } = await registerPerfUser(page, 'perf-excel-export');
  await signInPerfUser(page, username);
  await seedPerfCharacter(page, {
    name: 'Perf Excel Export',
    equipment: PERF_EQUIPMENT,
  });
  await page.goto('/', { waitUntil: 'networkidle' });

  // Прогреваем динамический чанк export-utils JSON-экспортом, чтобы мерить
  // именно Excel-путь, а не загрузку и разбор модуля при первом клике.
  const warmDownload = page.waitForEvent('download');
  await page.getByTestId('export-json').first().click();
  await warmDownload;

  await page.evaluate(() => {
    const durations: number[] = [];
    (window as unknown as { __excelLongTasks?: number[] }).__excelLongTasks =
      durations;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) durations.push(entry.duration);
    }).observe({ type: 'longtask', buffered: false });
  });

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-excel').first().click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  await page.waitForTimeout(200);

  const longTasks = await page.evaluate(
    () =>
      (window as unknown as { __excelLongTasks?: number[] }).__excelLongTasks ??
      [],
  );
  const maxLongTask = longTasks.reduce(
    (max, duration) => Math.max(max, duration),
    0,
  );
  const line = `экспорт 60 строк: long task ${Math.round(maxLongTask)} мс (${longTasks.length} шт.), файл ${download.suggestedFilename()}`;
  testInfo.annotations.push({ type: 'excel-export', description: line });
  console.log(`[perf] excel export: ${line}`);

  expect(maxLongTask).toBeLessThan(EXCEL_LONG_TASK_BUDGET_MS);
});

/** Этап 6: классы кэша — HTML no-store, статические иконки и вендор immutable. */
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

  // Scalar версионирован в имени файла: 5 МБ API-справочника не должны
  // скачиваться заново при каждом открытии `/api/docs`.
  const scalarDir = path.join(process.cwd(), 'public', 'vendor', 'scalar');
  const scalarFile = fs
    .readdirSync(scalarDir)
    .find((file) => /^api-reference-.+\.js$/.test(file));
  expect(scalarFile, 'нет vendored Scalar бандла').toBeTruthy();
  const scalar = await request.get(`/vendor/scalar/${scalarFile}`);
  expect(scalar.status()).toBe(200);
  expect(scalar.headers()['cache-control']).toContain('immutable');

  const line = 'HTML no-store; favicon/vendor immutable; Scalar immutable';
  testInfo.annotations.push({ type: 'cache-headers', description: line });
  console.log(`[perf] cache: ${line}`);
});
