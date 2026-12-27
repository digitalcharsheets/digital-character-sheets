import fs from 'node:fs';
import path from 'node:path';

import { NextRequest } from 'next/server';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { resetWriteSeqGuard } from '@/lib/characters';
import {
  DISPLAY_PAGE_RATE_LIMIT,
  resetAuthRateLimits,
} from '@/lib/security/rate-limit';
import { resetSiteSettingsCache, writeSiteSettings } from '@/lib/site-settings';
import { proxy } from '@/proxy';

import { removeDir, useTempDataDir } from '@tests/support';
import { registerAs } from '@tests/support/api-auth';

/**
 * ─── LANDMARK: MAINTENANCE GATE ────────────────────────────────────────────
 * Режим обслуживания: страницы уходят на `/maintenance`, API отвечает 503,
 * но вход и админ остаются доступными — иначе тумблер запирал бы сайт.
 */

let dataDir: string;

const openMaintenance = async () => {
  await writeSiteSettings({
    registration: { open: true },
    access: { loginRestrictedToStaff: false, maintenance: true },
  });
  resetSiteSettingsCache();
};

const request = (pathname: string, cookie?: string) =>
  new NextRequest(`http://localhost${pathname}`, {
    headers: cookie ? { cookie } : undefined,
  });

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
  resetWriteSeqGuard();
  resetSiteSettingsCache();
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
  resetSiteSettingsCache();
});

describe('proxy: режим обслуживания', () => {
  it('отдаёт x-request-id и сохраняет входящий', async () => {
    const response = await proxy(
      new NextRequest('http://localhost/', {
        headers: { 'x-request-id': 'req-12345678' },
      }),
    );
    expect(response.headers.get('x-request-id')).toBe('req-12345678');

    const generated = await proxy(request('/'));
    expect(generated.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('выключен — пропускает страницы', async () => {
    const response = await proxy(request('/about'));
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });

  it('включён — страницу переписывает на /maintenance', async () => {
    await openMaintenance();
    const response = await proxy(request('/'));
    const rewrite = response.headers.get('x-middleware-rewrite') ?? '';
    expect(rewrite).toContain('/maintenance');
  });

  it('вход и экран обслуживания остаются открытыми', async () => {
    await openMaintenance();
    expect(
      (await proxy(request('/login'))).headers.get('x-middleware-next'),
    ).toBe('1');
    expect(
      (await proxy(request('/maintenance'))).headers.get('x-middleware-next'),
    ).toBe('1');
    expect(
      (await proxy(request('/api/auth/session'))).headers.get(
        'x-middleware-next',
      ),
    ).toBe('1');
  });

  it('страница подключения /connect остаётся открытой', async () => {
    await openMaintenance();
    const response = await proxy(request('/connect'));
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('API отвечает 503 с reason maintenance', async () => {
    await openMaintenance();
    const response = await proxy(request('/api/characters'));
    expect(response.status).toBe(503);
    expect((await response.json()).reason).toBe('maintenance');
  });

  it('админ проходит на страницы', async () => {
    const { uid, cookie } = await registerAs('maint-admin');
    const profileFile = path.join(dataDir, 'users', uid, 'user.json');
    const profile = JSON.parse(fs.readFileSync(profileFile, 'utf8'));
    fs.writeFileSync(
      profileFile,
      JSON.stringify({ ...profile, role: 'admin' }),
    );

    await openMaintenance();

    const response = await proxy(request('/', cookie));
    expect(response.headers.get('x-middleware-next')).toBe('1');
  });

  it('обычный пользователь — нет', async () => {
    const { cookie } = await registerAs('maint-user');
    await openMaintenance();

    const response = await proxy(request('/', cookie));
    expect(response.headers.get('x-middleware-rewrite') ?? '').toContain(
      '/maintenance',
    );
  });
});

describe('proxy: журнал запросов', () => {
  it('не пишет http.request до завершения ответа роута', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const response = await proxy(request('/api/characters'));
      expect(response.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/i);
      const requestLogs = log.mock.calls
        .map((call) => String(call[0]))
        .filter((line) => line.includes('"event":"http.request"'));
      expect(requestLogs).toEqual([]);
    } finally {
      log.mockRestore();
    }
  });
});

describe('proxy: лимит страницы ТВ-экрана', () => {
  const displayRequest = () =>
    new NextRequest('http://localhost/display/ABCD-EFGH-JKMN-PQRS', {
      headers: { 'x-forwarded-for': '203.0.113.7' },
    });

  it('пропускает страницу и режет анонимный флуд 429 с Retry-After', async () => {
    for (let index = 0; index < DISPLAY_PAGE_RATE_LIMIT.limit; index += 1) {
      const response = await proxy(displayRequest());
      expect(response.headers.get('x-middleware-next')).toBe('1');
    }

    const blocked = await proxy(displayRequest());
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(blocked.headers.get('cache-control')).toContain('no-store');

    // API опрашивается отдельно: лимит страницы его не режет.
    const api = await proxy(
      new NextRequest('http://localhost/api/display/ABCD-EFGH-JKMN-PQRS', {
        headers: { 'x-forwarded-for': '203.0.113.7' },
      }),
    );
    expect(api.headers.get('x-middleware-next')).toBe('1');
  });
});
