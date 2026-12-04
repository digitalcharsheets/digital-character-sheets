import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as healthRoute } from '@/app/api/health/route';
import { GET as versionRoute } from '@/app/api/version/route';
import {
  APP_NAME,
  APP_VERSION,
  getAppInfo,
  shortenCommit,
} from '@/lib/app-info';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * /api/version в этих тестах не должен зависеть от того, запущен ли набор из
 * рабочей копии: `.git` мокаем как «нет клона», а чтение `.git` проверяется
 * отдельно — `tests/unit/git-commit.test.ts`.
 */
vi.mock('@/lib/git-commit', () => ({
  getGitCheckoutInfo: () => null,
  readGitCheckout: () => null,
  findGitDir: () => null,
  resetGitCheckoutCache: () => undefined,
}));

/**
 * /api/health и /api/version.
 *
 * Покрыто: 200/503 и вид проверок health, отсутствие путей/секретов в ответе,
 * no-store; версия/имя/commit/buildDate/commitShort/runtime и короткий кэш
 * version. Data-dir — временный каталог, реальные данные не трогаются.
 */
let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete process.env.DCS_DATA_DIR;
  removeDir(dataDir);
});

describe('GET /api/health', () => {
  it('200 и ok, когда data-dir доступен на запись', async () => {
    const response = await healthRoute();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');

    const body = await response.json();
    expect(body).toMatchObject({
      status: 'ok',
      version: APP_VERSION,
      checks: { dataDir: 'ok' },
    });
    expect(Number.isInteger(body.uptime)).toBe(true);
    expect(body.uptime).toBeGreaterThanOrEqual(0);
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);

    // Пробник не должен раскрывать путь к data-dir.
    expect(JSON.stringify(body)).not.toContain(dataDir);
  });

  it('503 и degraded, когда data-dir недоступен', async () => {
    process.env.DCS_DATA_DIR = path.join(dataDir, 'missing-data-dir');

    const response = await healthRoute();
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toContain('no-store');

    const body = await response.json();
    expect(body).toMatchObject({
      status: 'degraded',
      version: APP_VERSION,
      checks: { dataDir: 'error' },
    });
    expect(JSON.stringify(body)).not.toContain(dataDir);
    expect(JSON.stringify(body)).not.toContain('missing-data-dir');
  });
});

describe('GET /api/version', () => {
  it('отдаёт имя, версию, commit/ветку/buildDate, commitShort и runtime', async () => {
    // Полный SHA в верхнем регистре — как приходит VERCEL_GIT_COMMIT_SHA:
    // в ответе commit остаётся как есть, а commitShort уже обрезан и в нижнем.
    const sha = 'A077AEF1234567890ABCDEF1234567890ABCDEF';
    vi.stubEnv('DCS_GIT_COMMIT', sha);
    vi.stubEnv('DCS_GIT_BRANCH', 'release/0.5');
    vi.stubEnv('DCS_BUILD_DATE', '2026-01-01T00:00:00.000Z');

    const response = await versionRoute();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('max-age=300');

    const body = await response.json();
    expect(body).toEqual({
      name: APP_NAME,
      version: APP_VERSION,
      commit: sha,
      commitShort: 'a077aef',
      branch: 'release/0.5',
      buildDate: '2026-01-01T00:00:00.000Z',
      // В тестах NODE_ENV не production, поэтому id — случайный на процесс.
      buildId: expect.any(String),
      runtime: { node: process.version },
    });
    expect(JSON.stringify(body)).not.toContain(dataDir);
  });

  it('не выдумывает commit/ветку/buildDate, если нет ни env, ни .git', async () => {
    vi.stubEnv('DCS_GIT_COMMIT', '');
    vi.stubEnv('GIT_COMMIT', '');
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', '');
    vi.stubEnv('DCS_GIT_BRANCH', '');
    vi.stubEnv('GIT_BRANCH', '');
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', '');
    vi.stubEnv('DCS_BUILD_DATE', '');

    const body = await (await versionRoute()).json();
    expect(body.commit).toBeNull();
    expect(body.commitShort).toBeNull();
    expect(body.branch).toBeNull();
    expect(body.buildDate).toBeNull();
  });
});

describe('buildId', () => {
  function emptyCheckout(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-build-id-'));
  }

  it('в production без .next/BUILD_ID — deploymentId из окружения', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv(
      'NEXT_DEPLOYMENT_ID',
      'abfe32f5ccc8f430a4d695c7b13deff4522e0546',
    );
    const cwd = emptyCheckout();

    try {
      expect((await getAppInfo({ cwd })).buildId).toBe(
        'abfe32f5ccc8f430a4d695c7b13deff4522e0546',
      );
    } finally {
      removeDir(cwd);
    }
  });

  it('в production пересборка того же коммита меняет buildId', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    // Коммит один и тот же, а сборок две: сторож должен увидеть вторую.
    vi.stubEnv(
      'NEXT_DEPLOYMENT_ID',
      'abfe32f5ccc8f430a4d695c7b13deff4522e0546',
    );
    const cwd = emptyCheckout();
    fs.mkdirSync(path.join(cwd, '.next'));
    const buildIdFile = path.join(cwd, '.next', 'BUILD_ID');

    try {
      fs.writeFileSync(buildIdFile, 'first-build-id\n');
      expect((await getAppInfo({ cwd })).buildId).toBe('first-build-id');

      fs.writeFileSync(buildIdFile, 'second-build-id\n');
      expect((await getAppInfo({ cwd })).buildId).toBe('second-build-id');
    } finally {
      removeDir(cwd);
    }
  });

  it('вне production — случайный id процесса: стабилен и не равен commit', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv(
      'NEXT_DEPLOYMENT_ID',
      'abfe32f5ccc8f430a4d695c7b13deff4522e0546',
    );

    const first = (await getAppInfo()).buildId;
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    // Один процесс — один id: повторный запрос не должен выглядеть как деплой.
    expect((await getAppInfo()).buildId).toBe(first);

    // Рестарт процесса = потеря globalThis; только тогда id меняется (HMR его
    // сохраняет, поэтому вкладка не перезагружается на каждую правку).
    delete (globalThis as typeof globalThis & { __dcsBootId?: string })
      .__dcsBootId;
    expect((await getAppInfo()).buildId).not.toBe(first);
  });
});

describe('shortenCommit', () => {
  it('обрезает до 7 символов и приводит к нижнему регистру', () => {
    expect(shortenCommit('A077AEF1234567890ABCDEF')).toBe('a077aef');
    // Короткий commit не трогаем — меняется только регистр.
    expect(shortenCommit('a077aef')).toBe('a077aef');
    expect(shortenCommit(null)).toBeNull();
  });
});
