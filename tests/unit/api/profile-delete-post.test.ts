/** Удаление аккаунта: `POST /api/auth/profile/delete`. */

import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as profileDeletePost } from '@/app/api/auth/profile/delete/route';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import {
  loginIndexPath,
  readJson,
  removeDir,
  sessionHeaders,
  userPaths,
  useTempDataDir,
} from '@tests/support';
import { loginAs, TEST_PASSWORD } from '@tests/support/api-auth';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
});

const deleteRequest = (
  password: unknown,
  headers: Record<string, string> = {},
) =>
  new Request('http://localhost/api/auth/profile/delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ password }),
  });

describe('POST /api/auth/profile/delete', () => {
  it('без сессии — 401 и ничего не удаляет', async () => {
    const response = await profileDeletePost(deleteRequest(TEST_PASSWORD));
    expect(response.status).toBe(401);
    expect((await response.json()).reason).toBe('unauthorized');
  });

  it('верный пароль — 200, каталог и индекс удалены, cookie стёрта', async () => {
    const { uid } = await loginAs('delete-post');
    const response = await profileDeletePost(
      deleteRequest(TEST_PASSWORD, await sessionHeaders(uid)),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true });
    expect(response.headers.get('set-cookie')).toMatch(/dcs_session=;/);
    expect(fs.existsSync(userPaths(dataDir, uid).userDir)).toBe(false);
    expect(
      readJson(loginIndexPath(dataDir)).logins['delete-post'],
    ).toBeUndefined();
  });

  it('неверный пароль — 403, аккаунт остаётся', async () => {
    const { uid } = await loginAs('delete-post-wrong');
    const response = await profileDeletePost(
      deleteRequest('not-my-password', await sessionHeaders(uid)),
    );

    expect(response.status).toBe(403);
    expect((await response.json()).reason).toBe('invalid_password');
    expect(fs.existsSync(userPaths(dataDir, uid).userFile)).toBe(true);
  });
});
