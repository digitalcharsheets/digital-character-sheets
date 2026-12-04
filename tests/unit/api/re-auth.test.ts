import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as phraseRoute } from '@/app/api/auth/phrase/route';
import { POST as profileDelete } from '@/app/api/auth/profile/delete/route';
import { PUT as profileRoute } from '@/app/api/auth/profile/route';
import {
  DELETE as reauthDelete,
  GET as reauthGet,
  POST as reauthPost,
} from '@/app/api/auth/re-auth/route';
import { totpCodeForStep } from '@/lib/security/totp';
import { resetWriteSeqGuard } from '@/lib/server-storage';

import { removeDir, useTempDataDir } from '@tests/support';
import { loginAs, TEST_PASSWORD } from '@tests/support/api-auth';
import { json } from '@tests/support/http';
import {
  cookieOf,
  createTwoFactorHarness,
  enableTotpForUser,
} from '@tests/support/two-factor';

let dataDir: string;
let factory: ReturnType<typeof createTwoFactorHarness>;

const postJson = (
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

const getReq = (cookie: string) =>
  new Request('http://localhost/api/auth/re-auth', {
    headers: { cookie },
  });

beforeEach(() => {
  dataDir = useTempDataDir();
  factory = createTwoFactorHarness();
  factory.setup(dataDir);
  resetWriteSeqGuard();
});

afterEach(() => {
  factory?.teardown();
  removeDir(dataDir);
  resetWriteSeqGuard();
});

describe('POST /api/auth/re-auth', () => {
  it('без сессии — 401, без пароля — 400', async () => {
    expect((await reauthPost(json({ currentPassword: 'x' }))).status).toBe(401);
    const { cookie } = await loginAs('reauth-input');
    const res = await reauthPost(json({}, { cookie }));
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe('invalid_input');
  });

  it('неверный пароль — 403 invalid_password и без cookie', async () => {
    const { cookie } = await loginAs('reauth-wrong');
    const res = await reauthPost(
      json({ currentPassword: 'not-my-pass-1234' }, { cookie }),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).reason).toBe('invalid_password');
    expect(cookieOf(res, 'dcs_sudo')).toBeNull();
  });

  it('выдаёт окно, GET отдаёт состояние, DELETE снимает', async () => {
    const { cookie } = await loginAs('reauth-flow');
    const ok = await reauthPost(
      json({ currentPassword: TEST_PASSWORD }, { cookie }),
    );
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.active).toBe(true);
    expect(body.expiresAt).toBeTruthy();
    const sudoCookie = cookieOf(ok, 'dcs_sudo');
    expect(sudoCookie).toBeTruthy();

    const combined = `${cookie}; ${sudoCookie}`;
    const state = await reauthGet(getReq(combined));
    expect(state.status).toBe(200);
    expect(state.headers.get('cache-control')).toBe('no-store');
    const stateBody = await state.json();
    expect(stateBody.active).toBe(true);
    expect(stateBody.expiresAt).toBe(body.expiresAt);

    const cleared = await reauthDelete(getReq(combined));
    expect(cleared.status).toBe(200);
    expect((await cleared.json()).active).toBe(false);
    // Очистка приходит пустым значением cookie, а не отсутствием заголовка.
    expect(cookieOf(cleared, 'dcs_sudo')).toBe('dcs_sudo=');
    const afterClear = await reauthGet(getReq(combined));
    await expect(afterClear.json()).resolves.toMatchObject({ active: false });
  });

  it('лимитирует подбор: 11-я попытка — 429', async () => {
    const { cookie } = await loginAs('reauth-limit');
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const res = await reauthPost(
        json({ currentPassword: 'wrong-pass-1234' }, { cookie }),
      );
      expect([403, 429]).toContain(res.status);
    }
    const limited = await reauthPost(
      json({ currentPassword: TEST_PASSWORD }, { cookie }),
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
  });
});

describe('requireSudo в защищённых ручках', () => {
  it('без cookie и пароля — 403 sudo_required', async () => {
    const { cookie } = await loginAs('sudo-required');
    const res = await profileRoute(
      json(
        {
          newUsername: 'sudo-required',
          newDisplayName: 'Name',
          newPassword: 'new-pass-12345',
        },
        { cookie },
      ),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).reason).toBe('sudo_required');
  });

  it('старый клиент с currentPassword получает cookie (фолбэк)', async () => {
    const { cookie } = await loginAs('sudo-fallback');
    const res = await profileRoute(
      json(
        {
          newUsername: 'sudo-fallback',
          newDisplayName: 'Name',
          newPassword: 'new-pass-12345',
          currentPassword: TEST_PASSWORD,
        },
        { cookie },
      ),
    );
    expect(res.status).toBe(200);
    const sudoCookie = cookieOf(res, 'dcs_sudo');
    expect(sudoCookie).toBeTruthy();

    // Смена пароля снимает окно сразу: cookie выдана, но уже не действует.
    const state = await reauthGet(getReq(`${cookie}; ${sudoCookie}`));
    expect((await state.json()).active).toBe(false);

    // Старый клиент продолжает работать, присылая пароль на каждое действие.
    const phrase = await phraseRoute(
      json(
        {
          phrase: 'amber cobalt lantern silver ember frost',
          currentPassword: 'new-pass-12345',
        },
        { cookie },
      ),
    );
    expect(phrase.status).toBe(200);
  });

  it('активная sudo-cookie заменяет currentPassword', async () => {
    const { cookie } = await loginAs('sudo-active');
    const issued = await reauthPost(
      json({ currentPassword: TEST_PASSWORD }, { cookie }),
    );
    const sudoCookie = cookieOf(issued, 'dcs_sudo');
    expect(sudoCookie).toBeTruthy();

    const res = await profileRoute(
      json(
        {
          newUsername: 'sudo-active',
          newDisplayName: 'Name',
          newPassword: 'new-pass-12345',
        },
        { cookie: `${cookie}; ${sudoCookie}` },
      ),
    );
    expect(res.status).toBe(200);
  });
});

describe('TOTP и удаление', () => {
  it('re-auth требует код при включённом TOTP', async () => {
    const login = await loginAs('reauth-totp');
    const setup = await enableTotpForUser(login.uid, TEST_PASSWORD);
    const code = totpCodeForStep(
      setup.secret,
      Math.floor(Date.now() / 1000 / 30),
    );

    const withoutCode = await reauthPost(
      json({ currentPassword: TEST_PASSWORD }, { cookie: login.cookie }),
    );
    expect(withoutCode.status).toBe(403);
    expect((await withoutCode.json()).reason).toBe('totp_invalid');

    const withCode = await reauthPost(
      json({ currentPassword: TEST_PASSWORD, code }, { cookie: login.cookie }),
    );
    expect(withCode.status).toBe(200);
  });

  it('старый клиент меняет пароль/фразу без кода при включённом TOTP', async () => {
    const login = await loginAs('legacy-totp-password');
    await enableTotpForUser(login.uid, TEST_PASSWORD);

    const changed = await profileRoute(
      json(
        {
          newUsername: 'legacy-totp-password',
          newDisplayName: 'Name',
          newPassword: 'new-pass-12345',
          currentPassword: TEST_PASSWORD,
        },
        { cookie: login.cookie },
      ),
    );
    expect(changed.status).toBe(200);
    // Парольный фолбэк при включённом TOTP не открывает sudo-окно.
    const state = await reauthGet(getReq(login.cookie));
    expect((await state.json()).active).toBe(false);

    const phrase = await phraseRoute(
      json(
        {
          phrase: 'amber cobalt lantern silver ember frost',
          currentPassword: 'new-pass-12345',
        },
        { cookie: login.cookie },
      ),
    );
    expect(phrase.status).toBe(200);
  });

  it('POST profile/delete не принимает sudo вместо пароля и TOTP', async () => {
    const login = await loginAs('delete-totp');
    const setup = await enableTotpForUser(login.uid, TEST_PASSWORD);
    const code = totpCodeForStep(
      setup.secret,
      Math.floor(Date.now() / 1000 / 30),
    );
    const issued = await reauthPost(
      json({ currentPassword: TEST_PASSWORD, code }, { cookie: login.cookie }),
    );
    const sudoCookie = cookieOf(issued, 'dcs_sudo');
    expect(sudoCookie).toBeTruthy();

    const withoutCode = await profileDelete(
      postJson(
        'http://localhost/api/auth/profile/delete',
        { password: TEST_PASSWORD },
        { cookie: `${login.cookie}; ${sudoCookie}` },
      ),
    );
    expect(withoutCode.status).toBe(403);
    expect((await withoutCode.json()).reason).toBe('totp_invalid');

    const withCode = await profileDelete(
      postJson(
        'http://localhost/api/auth/profile/delete',
        { password: TEST_PASSWORD, code },
        { cookie: `${login.cookie}; ${sudoCookie}` },
      ),
    );
    expect(withCode.status).toBe(200);
  });
});
