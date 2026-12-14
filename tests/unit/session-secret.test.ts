import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getSessionSecret } from '@/lib/session';
import { getSessionSecretFile } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * `.session-secret`: одноразовый ключ подписи cookie. Создаётся эксклюзивно
 * (`wx`) с правами 0600 и fsync, не перезаписывается, не получает `.bak`;
 * параллельные вызовы и повторный запуск получают один и тот же секрет.
 */

let dataDir: string;
const originalSecretEnv = process.env.DCS_SESSION_SECRET;

beforeEach(() => {
  dataDir = useTempDataDir();
  delete process.env.DCS_SESSION_SECRET;
});

afterEach(() => {
  if (originalSecretEnv === undefined) delete process.env.DCS_SESSION_SECRET;
  else process.env.DCS_SESSION_SECRET = originalSecretEnv;
  removeDir(dataDir);
});

function readSecretFile(): string {
  return fs.readFileSync(getSessionSecretFile(), 'utf8');
}

describe('getSessionSecret: файл .session-secret', () => {
  it('создаёт ключ 0600, возвращает hex и переиспользует его', async () => {
    const first = await getSessionSecret();

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(readSecretFile()).toBe(`${first}\n`);
    expect(fs.statSync(getSessionSecretFile()).mode & 0o777).toBe(0o600);
    expect(fs.existsSync(`${getSessionSecretFile()}.bak`)).toBe(false);

    const second = await getSessionSecret();
    expect(second).toBe(first);
    expect(readSecretFile()).toBe(`${first}\n`);
    expect(
      fs.readdirSync(dataDir).filter((name) => name.endsWith('.tmp')),
    ).toEqual([]);
  });

  it('существующий секрет не перезаписывается', async () => {
    const existing = 'a'.repeat(64);
    fs.writeFileSync(getSessionSecretFile(), `${existing}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    });

    const secret = await getSessionSecret();

    expect(secret).toBe(existing);
    expect(readSecretFile()).toBe(`${existing}\n`);
    expect(fs.existsSync(`${getSessionSecretFile()}.bak`)).toBe(false);
  });

  it('параллельные вызовы получают один секрет (ветка EEXIST)', async () => {
    const [a, b] = await Promise.all([getSessionSecret(), getSessionSecret()]);

    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(readSecretFile()).toBe(`${a}\n`);
    expect(fs.statSync(getSessionSecretFile()).mode & 0o777).toBe(0o600);
    expect(
      fs.readdirSync(dataDir).filter((name) => name.endsWith('.tmp')),
    ).toEqual([]);
  });

  it('DCS_SESSION_SECRET приоритетнее файла и не создаёт его', async () => {
    process.env.DCS_SESSION_SECRET = '  env-secret-value  ';

    const secret = await getSessionSecret();

    expect(secret).toBe('env-secret-value');
    expect(fs.existsSync(getSessionSecretFile())).toBe(false);
  });
});
