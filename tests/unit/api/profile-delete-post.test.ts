/**
 * Удаление аккаунта: новый `POST /api/auth/profile/delete` и deprecated
 * `DELETE /api/auth/profile` — одна логика, общий результат.
 */

import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as profileDeletePost } from '@/app/api/auth/profile/delete/route';
import { DELETE as profileDeleteOld } from '@/app/api/auth/profile/route';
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
  method: 'POST' | 'DELETE',
  password: unknown,
  headers: Record<string, string> = {},
) =>
  new Request('http://localhost/api/auth/profile/delete', {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ password }),
  });

describe('POST /api/auth/profile/delete', () => {
  it('без сессии — 401 и ничего не удаляет', async () => {
    const response = await profileDeletePost(
      deleteRequest('POST', TEST_PASSWORD),
    );
    expect(response.status).toBe(401);
    expect((await response.json()).reason).toBe('unauthorized');
  });

  it('верный пароль — 200, каталог и индекс удалены, cookie стёрта', async () => {
    const { uid } = await loginAs('delete-post');
    const response = await profileDeletePost(
      deleteRequest('POST', TEST_PASSWORD, await sessionHeaders(uid)),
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
      deleteRequest('POST', 'not-my-password', await sessionHeaders(uid)),
    );

    expect(response.status).toBe(403);
    expect((await response.json()).reason).toBe('invalid_password');
    expect(fs.existsSync(userPaths(dataDir, uid).userFile)).toBe(true);
  });
});

describe('DELETE /api/auth/profile (deprecated)', () => {
  it('работает как раньше и помечает ответ Deprecation', async () => {
    const { uid } = await loginAs('delete-old');
    const response = await profileDeleteOld(
      deleteRequest('DELETE', TEST_PASSWORD, await sessionHeaders(uid)),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('deprecation')).toBe('true');
    expect(fs.existsSync(userPaths(dataDir, uid).userDir)).toBe(false);
  });
});
