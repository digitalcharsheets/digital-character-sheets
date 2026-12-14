import crypto from 'node:crypto';
import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  hashPassword,
  MIN_PASSWORD_LENGTH,
  passwordPolicyError,
  verifyPassword,
} from '@/lib/security/password';
import {
  createMemoryRateLimitStore,
  createRateLimiter,
  LOGIN_RATE_LIMIT,
  RECOVERY_RATE_LIMIT,
} from '@/lib/security/rate-limit';
import {
  hashSecret,
  isCurrentScryptParams,
  isScryptHash,
  verifySecretHash,
} from '@/lib/security/scrypt';
import { safeStringEqual } from '@/lib/security/timing';
import {
  consumeRecoveryToken,
  hashRecoveryToken,
  issueRecoveryToken,
  RECOVERY_TOKEN_TTL_MS,
  revokeRecoveryTokensForUser,
} from '@/lib/security/tokens';
import { getRecoveryTokensFile } from '@/lib/storage';

import { readJson, removeDir, useTempDataDir } from '@tests/support';

/**
 * Утилиты безопасности, на которых стоят восстановление доступа (SEC-1/SEC-4),
 * лимиты попыток (SEC-7/SEC-9) и сравнение секретов.
 *
 * Токены читают/пишут `<data-dir>/tokens.json`, поэтому каждый тест работает в
 * своём временном каталоге данных (useTempDataDir) — реальный ./data не
 * затрагивается.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('recovery-токены', () => {
  const uid = () => crypto.randomUUID();

  it('выдаёт токен, обменивает его на uid и гасит при повторной попытке', async () => {
    const owner = uid();
    const { token, expiresAt } = await issueRecoveryToken(owner);

    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());

    expect(await consumeRecoveryToken(token)).toEqual({
      success: true,
      uid: owner,
    });
    // Одноразовость: тот же токен второй раз не работает.
    expect(await consumeRecoveryToken(token)).toEqual({
      success: false,
      reason: 'invalid',
    });
  });

  it('хранит на диске только хэш токена, а не сам токен', async () => {
    const owner = uid();
    const { token } = await issueRecoveryToken(owner);

    const raw = fs.readFileSync(getRecoveryTokensFile(), 'utf8');
    const parsed = readJson(getRecoveryTokensFile()) as {
      version: number;
      tokens: Record<string, { uid: string; createdAt: string }>;
    };

    expect(parsed.version).toBe(1);
    expect(Object.keys(parsed.tokens)).toEqual([hashRecoveryToken(token)]);
    expect(parsed.tokens[hashRecoveryToken(token)].uid).toBe(owner);
    // Копия файла не даёт войти: значения токена в нём нет.
    expect(raw).not.toContain(token);
  });

  it('истекает по TTL: обмен просроченного токена отклоняется', async () => {
    const owner = uid();
    const issuedAt = Date.UTC(2026, 0, 1, 12, 0, 0);
    const { token } = await issueRecoveryToken(owner, {
      ttlMs: 60_000,
      nowMs: issuedAt,
    });

    expect(
      await consumeRecoveryToken(token, { nowMs: issuedAt + 60_001 }),
    ).toEqual({
      success: false,
      reason: 'expired',
    });
  });

  it('по умолчанию живёт 15 минут', async () => {
    const owner = uid();
    const issuedAt = Date.UTC(2026, 0, 1, 12, 0, 0);
    const { expiresAt } = await issueRecoveryToken(owner, { nowMs: issuedAt });

    expect(Date.parse(expiresAt) - issuedAt).toBe(RECOVERY_TOKEN_TTL_MS);
    expect(RECOVERY_TOKEN_TTL_MS).toBe(15 * 60 * 1000);
  });

  it('отклоняет мусорный, пустой и чужой токен', async () => {
    const owner = uid();
    const { token } = await issueRecoveryToken(owner);

    expect(await consumeRecoveryToken('')).toEqual({
      success: false,
      reason: 'invalid',
    });
    expect(await consumeRecoveryToken('not-a-token')).toEqual({
      success: false,
      reason: 'invalid',
    });
    expect(await consumeRecoveryToken(`${token}x`)).toEqual({
      success: false,
      reason: 'invalid',
    });
    // Мусор не должен погасить настоящий токен.
    expect(await consumeRecoveryToken(token)).toEqual({
      success: true,
      uid: owner,
    });
  });

  it('revokeRecoveryTokensForUser гасит все токены одного uid', async () => {
    const victim = uid();
    const other = uid();
    const first = await issueRecoveryToken(victim);
    const second = await issueRecoveryToken(victim);
    const survivor = await issueRecoveryToken(other);

    expect(await revokeRecoveryTokensForUser(victim)).toBe(2);
    expect((await consumeRecoveryToken(first.token)).success).toBe(false);
    expect((await consumeRecoveryToken(second.token)).success).toBe(false);
    expect(await consumeRecoveryToken(survivor.token)).toEqual({
      success: true,
      uid: other,
    });
  });

  it('не хранит токен для невалидного uid', async () => {
    await expect(issueRecoveryToken('../../etc/passwd')).rejects.toThrow(
      /valid uid/,
    );
    expect(fs.existsSync(getRecoveryTokensFile())).toBe(false);
  });

  it('битый файл токенов считается пустым, а не падением', async () => {
    fs.writeFileSync(getRecoveryTokensFile(), '{ broken', 'utf8');
    expect(await consumeRecoveryToken('whatever')).toEqual({
      success: false,
      reason: 'invalid',
    });

    const owner = uid();
    const { token } = await issueRecoveryToken(owner);
    expect(await consumeRecoveryToken(token)).toEqual({
      success: true,
      uid: owner,
    });
  });
});

describe('rate limit', () => {
  it('после исчерпания окна отвечает отказом с Retry-After', () => {
    const nowMs = 1_000_000;
    const limiter = createRateLimiter({ now: () => nowMs });

    for (let attempt = 1; attempt <= LOGIN_RATE_LIMIT.limit; attempt += 1) {
      const decision = limiter.check('login:1.2.3.4:hero', LOGIN_RATE_LIMIT);
      expect(decision.allowed).toBe(true);
      expect(decision.remaining).toBe(LOGIN_RATE_LIMIT.limit - attempt);
    }

    const blocked = limiter.check('login:1.2.3.4:hero', LOGIN_RATE_LIMIT);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(
      LOGIN_RATE_LIMIT.windowMs / 1000,
    );
  });

  it('окно скользящее: запросы освобождаются по мере старения', () => {
    let nowMs = 0;
    const rule = { limit: 2, windowMs: 1000 };
    const limiter = createRateLimiter({ now: () => nowMs });

    expect(limiter.check('k', rule).allowed).toBe(true);
    nowMs = 400;
    expect(limiter.check('k', rule).allowed).toBe(true);
    expect(limiter.check('k', rule).allowed).toBe(false);

    // Первая метка вышла из окна — снова есть один слот, вторая ещё держит.
    nowMs = 1001;
    expect(limiter.check('k', rule).allowed).toBe(true);
    expect(limiter.check('k', rule).allowed).toBe(false);

    nowMs = 1402;
    expect(limiter.check('k', rule).allowed).toBe(true);
  });

  it('ключи независимы и reset очищает историю', () => {
    const limiter = createRateLimiter();
    const rule = { limit: 1, windowMs: 60_000 };

    expect(limiter.check('a', rule).allowed).toBe(true);
    expect(limiter.check('a', rule).allowed).toBe(false);
    expect(limiter.check('b', rule).allowed).toBe(true);

    limiter.reset('a');
    expect(limiter.check('a', rule).allowed).toBe(true);

    limiter.reset();
    expect(limiter.check('b', rule).allowed).toBe(true);
  });

  it('recovery-окно строже входного', () => {
    expect(RECOVERY_RATE_LIMIT.limit).toBeLessThan(LOGIN_RATE_LIMIT.limit);
    expect(RECOVERY_RATE_LIMIT.windowMs).toBeGreaterThanOrEqual(
      LOGIN_RATE_LIMIT.windowMs,
    );
  });

  it('умеет работать на подменённом хранилище', () => {
    const store = createMemoryRateLimitStore();
    const writes: string[] = [];
    const spyStore = {
      read: (key: string) => store.read(key),
      write: (key: string, timestamps: number[]) => {
        writes.push(key);
        store.write(key, timestamps);
      },
      clear: () => store.clear(),
    };

    const limiter = createRateLimiter({ store: spyStore });
    expect(limiter.check('k', { limit: 1, windowMs: 1000 }).allowed).toBe(true);
    expect(limiter.check('k', { limit: 1, windowMs: 1000 }).allowed).toBe(
      false,
    );
    expect(writes).toEqual(['k', 'k']);
  });
});

describe('timing-safe сравнение', () => {
  it('совпадение и несовпадение строк', () => {
    expect(safeStringEqual('amber cobalt', 'amber cobalt')).toBe(true);
    expect(safeStringEqual('amber cobalt', 'amber cobalT')).toBe(false);
  });

  it('не оракулит длину: короткая и длинная строка сравнимы', () => {
    expect(safeStringEqual('a', 'a much longer secret value')).toBe(false);
    expect(safeStringEqual('', '')).toBe(true);
    expect(safeStringEqual('', 'x')).toBe(false);
  });
});

describe('пароли: scrypt и прозрачная миграция', () => {
  it('хэш имеет версионированный формат и уникальную соль', () => {
    const first = hashPassword('correct horse battery');
    const second = hashPassword('correct horse battery');

    expect(first).toMatch(
      /^scrypt\$32768\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/,
    );
    // Одинаковые пароли выглядят по-разному: соль на каждое значение своя.
    expect(first).not.toBe(second);
    expect(isScryptHash(first)).toBe(true);
    expect(verifyPassword(first, 'correct horse battery')).toEqual({
      valid: true,
      needsRehash: false,
    });
    expect(verifyPassword(second, 'correct horse battery').valid).toBe(true);
  });

  it('старые параметры scrypt помечаются на перехеширование', () => {
    const salt = crypto.randomBytes(16);
    const derived = crypto.scryptSync('old-pass-1234', salt, 32, {
      N: 16384,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024,
    });
    const oldHash = [
      'scrypt',
      16384,
      8,
      1,
      salt.toString('base64url'),
      derived.toString('base64url'),
    ].join('$');

    expect(isCurrentScryptParams(oldHash)).toBe(false);
    expect(verifyPassword(oldHash, 'old-pass-1234')).toEqual({
      valid: true,
      needsRehash: true,
    });
  });

  it('неверный пароль и битый хэш отклоняются без исключений', () => {
    const hash = hashPassword('correct horse battery');

    expect(verifyPassword(hash, 'wrong password')).toEqual({
      valid: false,
      needsRehash: false,
    });
    expect(verifyPassword('', 'anything').valid).toBe(false);
    expect(verifyPassword(null, 'anything').valid).toBe(false);
    expect(verifyPassword('scrypt$nonsense', 'anything').valid).toBe(false);
    // Слишком дорогие параметры в чужом файле не должны вешать процесс.
    expect(
      verifyPassword(
        'scrypt$999999999$8$1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA',
        'x',
      ).valid,
    ).toBe(false);
  });

  it('старый sha256-хэш принимается и помечается на перезапись', () => {
    const legacy = crypto
      .createHash('sha256')
      .update('legacy-pass-1234')
      .digest('hex');

    expect(verifyPassword(legacy, 'legacy-pass-1234')).toEqual({
      valid: true,
      needsRehash: true,
    });
    expect(verifyPassword(legacy, 'other-pass-1234')).toEqual({
      valid: false,
      needsRehash: false,
    });
  });

  it('политика: минимум 12, максимум 128, пустой пароль отдельно', () => {
    expect(passwordPolicyError('short-pass1')).toBe(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
    );
    expect(passwordPolicyError('')).toBe('Password is required.');
    expect(passwordPolicyError(undefined)).toBe('Password is required.');
    expect(passwordPolicyError('exactly-12-c')).toBeNull();
    expect(passwordPolicyError('x'.repeat(129))).toMatch(/at most 128/);
    expect(passwordPolicyError('x'.repeat(128))).toBeNull();
  });

  it('секрет из scrypt-хэша не восстанавливается', () => {
    const hash = hashPassword('correct horse battery');
    expect(hash).not.toContain('correct');
    expect(verifySecretHash(hash, 'correct horse battery')).toBe(true);
    expect(hashSecret('correct horse battery')).not.toBe(hash);
  });
});
