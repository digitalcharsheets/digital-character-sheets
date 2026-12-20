import fs from 'node:fs';
import path from 'node:path';

import { expect, type Page } from '@playwright/test';

/**
 * Общие помощники `@perf`: чтение манифеста бюджетов, метрики JS/RSC и
 * сидинг через `page.request`. Живут отдельно, чтобы `/share` и `/character`
 * проверяли одни и те же цифры одинаково.
 */
export interface PerfRouteBudget {
  jsBaselineBytes: number;
  jsBudgetBytes: number;
  htmlBaselineBytes?: number;
  htmlBudgetBytes?: number;
  rscBaselineBytes?: number;
  rscBudgetBytes?: number;
}

export interface PerfBudgets {
  version: number;
  web: {
    vitals: {
      lcpMs: number;
      cls: number;
      firstInputMs: number;
      bootRemovedMs: number;
    };
    routes: Record<string, PerfRouteBudget>;
    character: { inpMs: number; commitsMax: number };
    excel: { longTaskMs: number };
    vendor: {
      miniMinBytes: number;
      miniMaxBytes: number;
      fullStatus: number;
    };
  };
}

export const PERF_PASSWORD = 'perf-inventory-1234';
export const PERF_RECOVERY = 'amber cobalt lantern silver ember frost';

/** `perf/budgets.json` — единственный источник чисел; ошибка — не дефолт. */
export function readBudgets(): PerfBudgets {
  const file = path.join(process.cwd(), 'perf', 'budgets.json');
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(
      `[perf] не прочитан манифест бюджетов ${file}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const budgets = parsed as Partial<PerfBudgets>;
  if (budgets?.version !== 1 || !budgets.web?.vitals || !budgets.web?.routes) {
    throw new Error(`[perf] ${file}: нет обязательных полей web/vitals/routes`);
  }
  if (!budgets.web.character || !budgets.web.excel || !budgets.web.vendor) {
    throw new Error(
      `[perf] ${file}: нет обязательных полей character/excel/vendor`,
    );
  }
  return budgets as PerfBudgets;
}

export function routeBudget(
  budgets: PerfBudgets,
  route: keyof PerfBudgets['web']['routes'] | string,
): PerfRouteBudget {
  const entry = budgets.web.routes[route];
  expect(
    entry,
    `нет бюджета для маршрута ${route} в perf/budgets.json`,
  ).toBeDefined();
  return entry as PerfRouteBudget;
}

/**
 * Начальный JS страницы: уникальные `_next/static/chunks/*.js` по
 * `decodedBodySize` (без двойного счёта prefetch+load).
 */
export async function initialJs(page: Page) {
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

/**
 * Размер RSC-потока в HTML: сумма раскодированных payload'ов
 * `self.__next_f.push([1,"..."])`. Это машинная часть ответа гостевой
 * страницы, которая растёт при добавлении данных/полей в payload.
 */
export function rscBytesFromHtml(html: string): number {
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
  let total = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const payload = match[1]
      .replace(/\\n/g, '\n')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
    total += Buffer.byteLength(payload, 'utf8');
  }
  return total;
}

/** Детерминированный фикстурный лист: 60 строк инвентаря и заметки. */
export const PERF_EQUIPMENT = Array.from({ length: 60 }, (_, index) => ({
  id: `perf-item-${index}`,
  name: `Perf Item ${index}`,
  status: 'default',
}));
export const PERF_SHARE_NOTES = 'Perf share notes for the guest page. '.repeat(
  40,
);

/** Зарегистрировать пользователя через API (согласие — как в UI). */
export async function registerPerfUser(page: Page, prefix: string) {
  const username = `${prefix}-${Date.now()}`;
  const registered = await page.request.post('/api/auth/register', {
    data: {
      username,
      password: PERF_PASSWORD,
      displayName: prefix,
      recoveryPhrase: PERF_RECOVERY,
      consent: true,
      privacyVersion: (await import('../../src/lib/legal/privacy'))
        .PRIVACY_VERSION,
      termsVersion: (await import('../../src/lib/legal/terms')).TERMS_VERSION,
    },
  });
  expect(registered.status()).toBe(200);
  return { username, password: PERF_PASSWORD };
}

/** Войти через UI, чтобы cookie поставил браузер штатным путём. */
export async function signInPerfUser(page: Page, username: string) {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Username or Email', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PERF_PASSWORD);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), {
    timeout: 30_000,
  });
}

/** Создать лист (и при необходимости записать фикстуру) через API. */
export async function seedPerfCharacter(
  page: Page,
  options: {
    name: string;
    equipment?: typeof PERF_EQUIPMENT;
    notes?: string;
  },
): Promise<string> {
  const created = await page.request.post('/api/characters', {
    data: { systemId: 'dnd5e', name: options.name },
  });
  expect(created.status()).toBe(201);
  const id = (await created.json()).id as string;
  const patch: Record<string, unknown> = {};
  if (options.equipment) patch.equipment = options.equipment;
  if (options.notes !== undefined) patch.notes = options.notes;
  if (Object.keys(patch).length > 0) {
    const saved = await page.request.put(`/api/characters/${id}`, {
      headers: { 'if-match': '*' },
      data: patch,
    });
    expect(saved.status()).toBe(200);
  }
  return id;
}

/** Создать гостевую ссылку и вернуть токен. */
export async function createPerfShare(
  page: Page,
  characterId: string,
): Promise<string> {
  const share = await page.request.post(
    `/api/characters/${characterId}/share`,
    { data: { expiresInDays: null } },
  );
  expect(share.status()).toBe(201);
  return (await share.json()).token as string;
}
