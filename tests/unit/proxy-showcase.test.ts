import path from 'node:path';

import { NextRequest } from 'next/server';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetWriteSeqGuard } from '@/lib/characters';
import { getInstanceConfig } from '@/lib/config';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import { resetSiteSettingsCache } from '@/lib/site-settings';
import { proxy } from '@/proxy';

import { removeDir, useTempDataDir } from '@tests/support';
import { registerAs } from '@tests/support/api-auth';

let dataDir: string;
const saved = {
  path: process.env.DCS_CONFIG_PATH,
  inline: process.env.DCS_CONFIG,
};

function setShowcase(presentation: boolean, demo = false): void {
  process.env.DCS_CONFIG = JSON.stringify({
    showcase: { presentation, demo },
  });
  getInstanceConfig({ fresh: true });
}

const request = (pathname: string, cookie?: string) =>
  new NextRequest(`http://localhost${pathname}`, {
    headers: cookie ? { cookie } : undefined,
  });

const redirectTarget = (response: Response): string | null =>
  response.headers.get('location')
    ? new URL(response.headers.get('location')!).pathname
    : null;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
  resetWriteSeqGuard();
  resetSiteSettingsCache();
  process.env.DCS_CONFIG_PATH = path.join(dataDir, 'missing-config.json');
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
  resetSiteSettingsCache();
  if (saved.path === undefined) delete process.env.DCS_CONFIG_PATH;
  else process.env.DCS_CONFIG_PATH = saved.path;
  if (saved.inline === undefined) delete process.env.DCS_CONFIG;
  else process.env.DCS_CONFIG = saved.inline;
  getInstanceConfig({ fresh: true });
});

describe('proxy: публичная витрина', () => {
  it('по умолчанию отправляет анонима на /login, а /showcase — на /', async () => {
    setShowcase(false);

    const home = await proxy(request('/'));
    expect(home.status).toBe(307);
    expect(redirectTarget(home)).toBe('/login');
    expect(home.headers.get('cache-control')).toContain('no-store');

    const showcase = await proxy(request('/showcase'));
    expect(showcase.status).toBe(307);
    expect(redirectTarget(showcase)).toBe('/');

    expect((await proxy(request('/showcase/'))).status).toBe(307);
  });

  it('по умолчанию закрывает /demo и гостевой /new', async () => {
    setShowcase(false, false);

    expect(redirectTarget(await proxy(request('/demo')))).toBe('/');
    expect(redirectTarget(await proxy(request('/new')))).toBe('/login');
    expect(redirectTarget(await proxy(request('/new/manual')))).toBe('/login');
  });

  it('demo=true открывает /demo и гостевой /new, не открывая витрину', async () => {
    setShowcase(false, true);

    expect(
      (await proxy(request('/demo'))).headers.get('x-middleware-next'),
    ).toBe('1');
    expect(
      (await proxy(request('/new'))).headers.get('x-middleware-next'),
    ).toBe('1');
    expect(
      (await proxy(request('/new/manual'))).headers.get('x-middleware-next'),
    ).toBe('1');
    expect(redirectTarget(await proxy(request('/')))).toBe('/login');
    expect(redirectTarget(await proxy(request('/showcase')))).toBe('/');
  });

  it('demo=false пускает только вошедшего на /new', async () => {
    setShowcase(false, false);
    const { cookie } = await registerAs('showcase-gm');

    expect(
      (await proxy(request('/new', cookie))).headers.get('x-middleware-next'),
    ).toBe('1');
    expect(
      (await proxy(request('/new/manual', cookie))).headers.get(
        'x-middleware-next',
      ),
    ).toBe('1');
  });

  it('вошедшего на / не отправляет на вход, но /showcase без витрины не открывает', async () => {
    setShowcase(false);
    const { cookie } = await registerAs('showcase-user');

    expect(
      (await proxy(request('/', cookie))).headers.get('x-middleware-next'),
    ).toBe('1');
    expect(redirectTarget(await proxy(request('/showcase', cookie)))).toBe('/');
  });

  it('presentation=true открывает / анониму и /showcase любому', async () => {
    setShowcase(true);
    const { cookie } = await registerAs('showcase-member');

    expect((await proxy(request('/'))).headers.get('x-middleware-next')).toBe(
      '1',
    );
    expect(
      (await proxy(request('/showcase'))).headers.get('x-middleware-next'),
    ).toBe('1');
    expect(
      (await proxy(request('/showcase', cookie))).headers.get(
        'x-middleware-next',
      ),
    ).toBe('1');
  });
});
