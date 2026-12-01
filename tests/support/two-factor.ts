/**
 * Общая обвязка тестов входа по коду: временный data-dir, тестовый почтовый
 * конфиг, ключ TOTP и разбор двух `Set-Cookie` из одного ответа.
 *
 * Двухступенчатый вход проверяется двумя файлами (настройка способа и сам
 * вход) — без общей обвязки их `beforeEach` разъезжались бы и дублировались.
 */

import crypto from 'node:crypto';

import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import { totpCodeForStep } from '@/lib/security/totp';
import { enableTotp, startTotpSetup } from '@/lib/totp-service';

import { removeDir } from './data-dir';
import {
  restoreMailEnv,
  saveMailEnv,
  writeMailConfig,
  type SavedMailEnv,
} from './mail-config';

export interface TwoFactorHarness {
  /** Временный каталог данных текущего теста. */
  readonly dataDir: string;
  /** Включить или выключить почтовый канал (dev-транспорт `file`). */
  setMail(enabled: boolean): void;
  /** Создать вторую сессию того же аккаунта (другое «устройство» не нужно). */
  reset(): void;
}

const TOTP_KEY = crypto.randomBytes(32).toString('base64');

/**
 * Завести обвязку. `setup(dataDir)` идёт в `beforeEach` (каталог создаёт сам
 * тест через `useTempDataDir`), `teardown()` — в `afterEach`.
 */
export function createTwoFactorHarness(): {
  setup(dataDir: string): TwoFactorHarness;
  teardown(): void;
} {
  let dataDir = '';
  let saved: SavedMailEnv = {};

  return {
    setup(dir: string): TwoFactorHarness {
      dataDir = dir;
      saved = saveMailEnv();
      process.env.DCS_TOTP_KEY = TOTP_KEY;
      resetAuthRateLimits();
      return {
        get dataDir() {
          return dataDir;
        },
        setMail(enabled: boolean): void {
          writeMailConfig(dataDir, enabled);
        },
        reset(): void {
          resetAuthRateLimits();
        },
      };
    },
    teardown(): void {
      restoreMailEnv(saved);
      delete process.env.DCS_TOTP_KEY;
      removeDir(dataDir);
    },
  };
}

/**
 * Включить TOTP тестовому аккаунту и вернуть секрет с текущим шагом.
 * Ошибка установки — повод упасть: тест дальше проверяет вход, а не настройку.
 */
export async function enableTotpForUser(
  uid: string,
  password: string,
): Promise<{ secret: string; step: number }> {
  const setup = await startTotpSetup(uid, password);
  if (!setup.success) throw new Error('totp setup failed');
  const step = Math.floor(Date.now() / 1000 / 30);
  const enabled = await enableTotp(uid, totpCodeForStep(setup.secret, step));
  if (!enabled.success) throw new Error('totp enable failed');
  return { secret: setup.secret, step };
}

/** Все `Set-Cookie` ответа: несколько штук склеивать запятой нельзя. */
function setCookies(response: Response): string[] {
  const headers = response.headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof headers.getSetCookie === 'function') {
    return headers.getSetCookie();
  }
  return [response.headers.get('set-cookie') ?? ''];
}

/** Пара `name=value` нужной cookie из ответа. */
export function cookieOf(response: Response, name: string): string | null {
  for (const raw of setCookies(response)) {
    if (!raw) continue;
    const pair = raw.split(';')[0];
    if (pair.startsWith(`${name}=`)) return pair;
  }
  return null;
}

/** Склеенные cookie ответа — чтобы проверить, чего в них нет. */
export function allCookies(response: Response): string {
  return setCookies(response).join('; ');
}
