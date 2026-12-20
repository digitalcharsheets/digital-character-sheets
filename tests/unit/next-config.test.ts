import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { API_VERSION } from '@/lib/api-version';
import { openApiDocument } from '@/lib/openapi';

/**
 * Регрессия Next 16: dev-сервер блокирует cross-origin запросы к dev-ресурсам
 * (/_next/hmr) и без явного allowedDevOrigins страницы за реверс-прокси
 * перестают гидратироваться. Полный сценарий проверяет `npm run test:dev`
 * (scripts/dev-smoke.mjs), а этот тест в быстром гейте ловит случайное
 * удаление/сужение списка.
 */
let nextConfig: typeof import('../../next.config').default;
let savedConfigPath: string | undefined;
let savedConfig: string | undefined;

beforeAll(async () => {
  savedConfigPath = process.env.DCS_CONFIG_PATH;
  savedConfig = process.env.DCS_CONFIG;
  process.env.DCS_CONFIG_PATH = path.join(
    os.tmpdir(),
    'dcs-no-local-config.json',
  );
  process.env.DCS_CONFIG = JSON.stringify({
    dev: {
      allowedOrigins: [
        'localhost',
        '127.0.0.1',
        'dev.dcsheets.space',
        'dcsheets.space',
      ],
    },
  });
  nextConfig = (await import('../../next.config')).default;
});

afterAll(() => {
  if (savedConfigPath === undefined) delete process.env.DCS_CONFIG_PATH;
  else process.env.DCS_CONFIG_PATH = savedConfigPath;
  if (savedConfig === undefined) delete process.env.DCS_CONFIG;
  else process.env.DCS_CONFIG = savedConfig;
});

describe('next.config: allowedDevOrigins для стендов за реверс-прокси', () => {
  it('разрешает домены дев- и прод-стенда', () => {
    expect(nextConfig.allowedDevOrigins ?? []).toEqual(
      expect.arrayContaining(['dev.dcsheets.space', 'dcsheets.space']),
    );
  });

  it('разрешает локальную разработку', () => {
    expect(nextConfig.allowedDevOrigins ?? []).toEqual(
      expect.arrayContaining(['localhost', '127.0.0.1']),
    );
  });
});

/**
 * SEC-11: браузерные границы. CSP/anti-frame/nosniff не зависят от серверного
 * кода, поэтому их случайное удаление должен ловить быстрый гейт, а не только
 * ручная проверка заголовков на стенде.
 */
describe('next.config: заголовки безопасности (SEC-11)', () => {
  const getHeaders = async () => {
    const headers = await nextConfig.headers?.();
    expect(headers).toBeTruthy();
    const entry = headers!.find((item) => item.source === '/:path*');
    expect(entry, 'нет правила для /:path*').toBeTruthy();
    return new Map(entry!.headers.map((h) => [h.key, h.value]));
  };

  it('отдаёт CSP, anti-frame, nosniff и Referrer-Policy', async () => {
    const headers = await getHeaders();

    const csp = headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(headers.get('X-Frame-Options')).toBe('DENY');
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe(
      'strict-origin-when-cross-origin',
    );
    expect(headers.get('Permissions-Policy')).toMatch(/camera=\(\)/);
  });

  it('CSP не запрещает собственные скрипты и стили Next', async () => {
    const csp = (await getHeaders()).get('Content-Security-Policy') ?? '';
    // Без этих директив приложение не гидратируется и теряет вёрстку.
    expect(csp).toMatch(/script-src [^;]*'self'/);
    expect(csp).toMatch(/style-src [^;]*'self'/);
    expect(csp).toMatch(/style-src [^;]*'unsafe-inline'/);
  });

  it('выключает X-Powered-By и image optimizer', () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    // Оптимизатор без `next/image` — лишний открытый эндпоинт наружу.
    expect(nextConfig.images).toEqual({ unoptimized: true });
  });
});

describe('next.config: страница входа не индексируется', () => {
  it('отдаёт X-Robots-Tag noindex для /login', async () => {
    const headers = await nextConfig.headers?.();
    const entry = headers!.find((item) => item.source === '/login');
    expect(entry, 'нет правила для /login').toBeTruthy();
    const header = entry!.headers.find((item) => item.key === 'X-Robots-Tag');
    expect(header?.value).toContain('noindex');
  });
});

describe('next.config: страница подключения не индексируется и не кэшируется', () => {
  it('отдаёт X-Robots-Tag noindex и Cache-Control no-store для /connect', async () => {
    const headers = await nextConfig.headers?.();
    const entry = headers!.find((item) => item.source === '/connect');
    expect(entry, 'нет правила для /connect').toBeTruthy();
    const byKey = new Map(
      entry!.headers.map((header) => [header.key, header.value]),
    );
    expect(byKey.get('X-Robots-Tag')).toContain('noindex');
    expect(byKey.get('Cache-Control')).toBe('no-store');
  });
});

describe('next.config: приватность гостевой ссылки', () => {
  const getShareHeaders = async () => {
    const headers = await nextConfig.headers?.();
    const entry = headers!.find((item) => item.source === '/share/:path*');
    expect(entry, 'нет правила для /share/:path*').toBeTruthy();
    return new Map(entry!.headers.map((header) => [header.key, header.value]));
  };

  it('запрещает индексацию и кэш токена в URL', async () => {
    const headers = await getShareHeaders();

    expect(headers.get('X-Robots-Tag')).toContain('noindex');
    expect(headers.get('Cache-Control')).toBe('no-store');
    expect(headers.get('Referrer-Policy')).toBe('no-referrer');
  });
});

describe('next.config: immutable-вендор', () => {
  it('SheetJS и Scalar отдаются immutable после общего no-store', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const cacheOf = (source: string) => {
      const entry = rules.find((item) => item.source === source);
      expect(entry, `нет правила для ${source}`).toBeTruthy();
      return new Map(
        entry!.headers.map((header) => [header.key, header.value]),
      ).get('Cache-Control');
    };

    expect(cacheOf('/vendor/xlsx/:path*')).toBe(
      'public, max-age=31536000, immutable',
    );
    // Scalar версионирован в имени файла; README/LICENSE рядом с бандлом —
    // нет, поэтому immutable только для `api-reference-<version>.js`.
    expect(cacheOf('/vendor/scalar/api-reference-:version.js')).toBe(
      'public, max-age=31536000, immutable',
    );

    const broad = rules.findIndex(
      (item) => item.source === '/((?!_next/static|api/characters).*)',
    );
    const xlsx = rules.findIndex(
      (item) => item.source === '/vendor/xlsx/:path*',
    );
    const scalar = rules.findIndex(
      (item) => item.source === '/vendor/scalar/api-reference-:version.js',
    );
    expect(broad).toBeGreaterThanOrEqual(0);
    expect(xlsx).toBeGreaterThan(broad);
    expect(scalar).toBeGreaterThan(broad);
  });
});

describe('next.config: кэш API списка', () => {
  const getRule = async (source: string) => {
    const headers = await nextConfig.headers?.();
    const entry = headers!.find((item) => item.source === source);
    expect(entry, `нет правила для ${source}`).toBeTruthy();
    return new Map(entry!.headers.map((header) => [header.key, header.value]));
  };

  it('список листов — private, no-cache; подпути и order — no-store', async () => {
    expect((await getRule('/api/characters')).get('Cache-Control')).toBe(
      'private, no-cache',
    );
    // Подпути листа (история, ссылка, архив) остаются no-store.
    expect(
      (await getRule('/api/characters/:id/:rest+')).get('Cache-Control'),
    ).toBe('no-store');
    expect((await getRule('/api/characters/order')).get('Cache-Control')).toBe(
      'no-store',
    );
  });

  it('один лист не накрыт правилом no-store: он ставит ETag и no-cache сам', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const broad = rules.find(
      (item) =>
        item.source === '/api/characters/:path+' ||
        item.source === '/api/characters/:id',
    );
    expect(
      broad,
      'широкое правило перекрыло бы GET одного листа',
    ).toBeUndefined();
  });

  it('все ответы /api несут X-API-Version из версии контракта', async () => {
    expect((await getRule('/api/:path*')).get('X-API-Version')).toBe(
      API_VERSION,
    );
    expect(openApiDocument.info.version).toBe(API_VERSION);
  });

  it('HTML не попал под API-правило', async () => {
    const headers = await nextConfig.headers?.();
    const html = headers!.find(
      (item) => item.source === '/((?!_next/static|api/characters).*)',
    );
    expect(html).toBeTruthy();
    expect(
      new Map(html!.headers.map((header) => [header.key, header.value])).get(
        'Cache-Control',
      ),
    ).toBe('no-store');
  });
});

describe('next.config: приватность столов и приглашений', () => {
  const getRuleHeaders = async (source: string) => {
    const headers = await nextConfig.headers?.();
    const entry = headers!.find((item) => item.source === source);
    expect(entry, `нет правила для ${source}`).toBeTruthy();
    return new Map(entry!.headers.map((header) => [header.key, header.value]));
  };

  it('/join и /display закрыты от индексации, кэша и Referer', async () => {
    for (const source of ['/join/:path*', '/display/:path*']) {
      const headers = await getRuleHeaders(source);
      expect(headers.get('X-Robots-Tag')).toContain('noindex');
      expect(headers.get('Cache-Control')).toBe('no-store');
      expect(headers.get('Referrer-Policy')).toBe('no-referrer');
    }
  });

  it('/tables не индексируется', async () => {
    const headers = await getRuleHeaders('/tables/:path*');
    expect(headers.get('X-Robots-Tag')).toContain('noindex');
  });
});
