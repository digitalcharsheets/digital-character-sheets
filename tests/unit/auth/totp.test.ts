import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  authenticateUser,
  resetCredentialsWithToken,
  verifySecondFactor,
} from '@/lib/identity';
import { issueRecoveryToken } from '@/lib/security/tokens';
import { getTotpKey, totpCodeForStep } from '@/lib/security/totp';
import {
  disableTotp,
  enableTotp,
  regenerateBackupCodes,
  startTotpSetup,
} from '@/lib/totp-service';

import { readJson, removeDir, userPaths, useTempDataDir } from '@tests/support';

let dataDir: string;
const PASSWORD = 'totp-pass-1234';

beforeEach(() => {
  dataDir = useTempDataDir();
  process.env.DCS_TOTP_KEY = crypto.randomBytes(32).toString('base64');
});

afterEach(() => {
  delete process.env.DCS_TOTP_KEY;
  removeDir(dataDir);
});

async function createUser(login = 'totp-user') {
  const result = await authenticateUser(login, PASSWORD);
  return result.user!.uid;
}

const currentStep = () => Math.floor(Date.now() / 1000 / 30);
const codeFor = (secret: string, delta = 1) =>
  totpCodeForStep(secret, currentStep() + delta);

describe('TOTP: enrollment, вход и backup-коды', () => {
  it('включает TOTP, требует код на входе и отвергает повтор', async () => {
    const uid = await createUser();
    const setup = await startTotpSetup(uid, PASSWORD);
    expect(setup.success).toBe(true);
    if (!setup.success) return;

    const stored = readJson(userPaths(dataDir, uid).userFile);
    expect(stored.totp?.secret).toBeTruthy();
    expect(stored.totp.secret).not.toContain(setup.secret);
    expect(
      fs.readFileSync(userPaths(dataDir, uid).userFile, 'utf8'),
    ).not.toContain(setup.secret);

    const enabled = await enableTotp(uid, codeFor(setup.secret, 0));
    expect(enabled.success).toBe(true);
    if (!enabled.success) return;
    expect(enabled.backupCodes).toHaveLength(10);

    const withoutCode = await authenticateUser('totp-user', PASSWORD);
    expect(withoutCode.success).toBe(false);
    expect(withoutCode.reason).toBe('two_factor_required');
    expect(withoutCode.methods).toEqual(['totp']);

    // Код фиксируем один раз: иначе на границе 30-секундного шага повторный
    // вызов codeFor() дал бы уже другой (неиспользованный) код, и anti-replay
    // не проверялся бы.
    const loginCode = codeFor(setup.secret, 1);
    const withCode = await authenticateUser('totp-user', PASSWORD, undefined, {
      totpCode: loginCode,
    });
    expect(withCode.success).toBe(true);

    // Тот же код повторно не принимается (anti-replay по lastStep).
    const replay = await authenticateUser('totp-user', PASSWORD, undefined, {
      totpCode: loginCode,
    });
    expect(replay.success).toBe(false);
    expect(replay.reason).toBe('totp_invalid');
  });

  it('backup-код одноразовый', async () => {
    const uid = await createUser('totp-backup');
    const setup = await startTotpSetup(uid, PASSWORD);
    if (!setup.success) throw new Error('setup failed');
    const enabled = await enableTotp(uid, codeFor(setup.secret, 0));
    if (!enabled.success) throw new Error('enable failed');
    const backup = enabled.backupCodes[0];

    const first = await authenticateUser('totp-backup', PASSWORD, undefined, {
      totpCode: backup,
    });
    expect(first.success).toBe(true);

    const second = await authenticateUser('totp-backup', PASSWORD, undefined, {
      totpCode: backup,
    });
    expect(second.success).toBe(false);
    expect(second.reason).toBe('totp_invalid');
  });

  it('перегенерация и выключение требуют пароль/код', async () => {
    const uid = await createUser('totp-manage');
    const setup = await startTotpSetup(uid, PASSWORD);
    if (!setup.success) throw new Error('setup failed');
    const enabled = await enableTotp(uid, codeFor(setup.secret, 0));
    if (!enabled.success) throw new Error('enable failed');

    const wrongPassword = await regenerateBackupCodes(uid, 'wrong-pass-1234');
    expect(wrongPassword.success).toBe(false);
    if (wrongPassword.success) throw new Error('expected failure');
    expect(wrongPassword.reason).toBe('invalid_password');

    const regenerated = await regenerateBackupCodes(uid, PASSWORD);
    expect(regenerated.success).toBe(true);
    if (!regenerated.success) return;
    expect(regenerated.backupCodes[0]).not.toBe(enabled.backupCodes[0]);

    const disabled = await disableTotp(uid, PASSWORD, codeFor(setup.secret, 1));
    expect(disabled.success).toBe(true);
    expect(readJson(userPaths(dataDir, uid).userFile).totp).toBeUndefined();
    expect((await authenticateUser('totp-manage', PASSWORD)).success).toBe(
      true,
    );
  });

  it('работает без DCS_TOTP_KEY: ключ создаётся в data-dir', async () => {
    delete process.env.DCS_TOTP_KEY;
    const uid = await createUser('totp-file-key');
    const setup = await startTotpSetup(uid, PASSWORD);
    expect(setup.success).toBe(true);
    if (!setup.success) return;

    const keyFile = path.join(dataDir, '.totp-key');
    expect(fs.existsSync(keyFile)).toBe(true);
    expect(fs.statSync(keyFile).mode & 0o777).toBe(0o600);

    const enabled = await enableTotp(uid, codeFor(setup.secret, 0));
    expect(enabled.success).toBe(true);
  });

  it('восстановление доступа отключает TOTP', async () => {
    const uid = await createUser('totp-recover');
    const setup = await startTotpSetup(uid, PASSWORD);
    if (!setup.success) throw new Error('setup failed');
    await enableTotp(uid, codeFor(setup.secret, 0));

    const { token } = await issueRecoveryToken(uid);
    const reset = await resetCredentialsWithToken(
      token,
      'new-pass-1234',
      'new phrase here silver ember frost',
    );
    expect(reset.success).toBe(true);
    expect(readJson(userPaths(dataDir, uid).userFile).totp).toBeUndefined();
    expect(
      (await authenticateUser('totp-recover', 'new-pass-1234')).success,
    ).toBe(true);
  });

  it('без доступного ключа вход не обходится паролем', async () => {
    const uid = await createUser('totp-nokey');
    const setup = await startTotpSetup(uid, PASSWORD);
    if (!setup.success) throw new Error('setup failed');
    await enableTotp(uid, codeFor(setup.secret, 0));

    // Другой ключ: секрет в профиле есть, расшифровать нечем.
    process.env.DCS_TOTP_KEY = Buffer.alloc(32, 7).toString('base64');
    const withoutCode = await authenticateUser('totp-nokey', PASSWORD);
    expect(withoutCode.success).toBe(false);
    // Сессии нет и близко: пароль открывает только вторую ступень.
    expect(withoutCode.reason).toBe('two_factor_required');
    expect(withoutCode.methods).toEqual(['totp']);

    const second = await verifySecondFactor(uid, 'totp', '123456');
    expect(second.success).toBe(false);
    expect(second.success === false && second.reason).toBe('totp_unavailable');
  });

  it('битый ключ не превращает вход в 500', async () => {
    const uid = await createUser('totp-broken-key');
    const setup = await startTotpSetup(uid, PASSWORD);
    if (!setup.success) throw new Error('setup failed');
    await enableTotp(uid, codeFor(setup.secret, 0));

    process.env.DCS_TOTP_KEY = 'not-a-valid-key';
    const attempt = await authenticateUser('totp-broken-key', PASSWORD);
    expect(attempt.success).toBe(false);
    expect(attempt.reason).toBe('totp_unavailable');
  });
});

describe('ключ .totp-key: эксклюзивное создание', () => {
  it('существующий ключ не перезаписывается и не получает .bak', () => {
    delete process.env.DCS_TOTP_KEY;
    const keyFile = path.join(dataDir, '.totp-key');
    const existing = crypto.randomBytes(32).toString('base64');
    fs.writeFileSync(keyFile, `${existing}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.chmodSync(keyFile, 0o600);

    const key = getTotpKey();

    expect(key).not.toBeNull();
    expect(key!.toString('base64')).toBe(existing);
    expect(fs.readFileSync(keyFile, 'utf8')).toBe(`${existing}\n`);
    expect(fs.statSync(keyFile).mode & 0o777).toBe(0o600);
    expect(fs.existsSync(`${keyFile}.bak`)).toBe(false);
    expect(
      fs.readdirSync(dataDir).filter((name) => name.endsWith('.tmp')),
    ).toEqual([]);
  });

  it('гонка на создании: EEXIST читает уже созданный ключ (sync-путь)', () => {
    delete process.env.DCS_TOTP_KEY;
    const keyFile = path.join(dataDir, '.totp-key');
    const existing = crypto.randomBytes(32).toString('base64');
    fs.writeFileSync(keyFile, `${existing}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });

    // Имитируем гонку: первый readOrCreateKeyFile «не видит» файл (ENOENT),
    // openSync('wx') получает EEXIST, и ключ читается повторно.
    const realReadFileSync = fs.readFileSync.bind(fs) as typeof fs.readFileSync;
    let reads = 0;
    const readSpy = vi.spyOn(fs, 'readFileSync').mockImplementation(((
      ...args: unknown[]
    ) => {
      reads += 1;
      if (reads === 1) {
        throw Object.assign(new Error('ENOENT: no such file'), {
          code: 'ENOENT',
        });
      }
      return (realReadFileSync as (...a: unknown[]) => unknown)(...args);
    }) as typeof fs.readFileSync);

    let key: Buffer | null = null;
    try {
      key = getTotpKey();
    } finally {
      readSpy.mockRestore();
    }

    expect(reads).toBeGreaterThanOrEqual(2);
    expect(key).not.toBeNull();
    expect(key!.toString('base64')).toBe(existing);
    expect(fs.readFileSync(keyFile, 'utf8')).toBe(`${existing}\n`);
    expect(fs.existsSync(`${keyFile}.tmp`)).toBe(false);
  });
});
