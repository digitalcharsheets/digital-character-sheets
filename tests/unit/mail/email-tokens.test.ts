import crypto from 'node:crypto';
import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getEmailTokensFile } from '@/lib/data-dir';
import { newUid } from '@/lib/ids';
import {
  consumeEmailToken,
  EMAIL_RESET_TTL_MS,
  EMAIL_TOKEN_MAX_ATTEMPTS,
  EMAIL_VERIFY_TTL_MS,
  issueEmailToken,
  pruneEmailTokens,
  revokeEmailTokensForUser,
} from '@/lib/mail/tokens';

import { readJson, removeDir, useTempDataDir } from '@tests/support';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

const sha256 = (value: string) =>
  crypto.createHash('sha256').update(value).digest('hex');

const NOW = Date.parse('2026-12-01T12:00:00.000Z');

describe('email tokens', () => {
  it('хранит только хэш токена и emailHash, не адрес', async () => {
    const uid = newUid();
    const { token } = await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'Hero@Example.com',
      nowMs: NOW,
    });

    const raw = fs.readFileSync(getEmailTokensFile(), 'utf8');
    expect(raw).not.toContain(token);
    expect(raw).not.toContain('hero@example.com');
    expect(raw).not.toContain('Hero@Example.com');

    const file = readJson(getEmailTokensFile());
    expect(file.tokens[sha256(token)]).toMatchObject({
      uid,
      kind: 'verify',
      emailHash: sha256('hero@example.com'),
      attempts: 0,
    });
  });

  it('обменивается один раз', async () => {
    const uid = newUid();
    const { token } = await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'hero@example.com',
      nowMs: NOW,
    });

    const first = await consumeEmailToken(token, 'verify', { nowMs: NOW });
    expect(first).toEqual({
      success: true,
      uid,
      emailHash: sha256('hero@example.com'),
    });

    const second = await consumeEmailToken(token, 'verify', { nowMs: NOW });
    expect(second).toEqual({ success: false, reason: 'invalid' });
  });

  it('истекает по TTL verify и reset', async () => {
    const uid = newUid();
    const verify = await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'hero@example.com',
      nowMs: NOW,
    });
    expect(
      await consumeEmailToken(verify.token, 'verify', {
        nowMs: NOW + EMAIL_VERIFY_TTL_MS,
      }),
    ).toEqual({ success: false, reason: 'expired' });

    const reset = await issueEmailToken({
      uid,
      kind: 'reset',
      email: 'hero@example.com',
      nowMs: NOW,
    });
    expect(
      await consumeEmailToken(reset.token, 'reset', {
        nowMs: NOW + EMAIL_RESET_TTL_MS,
      }),
    ).toEqual({ success: false, reason: 'expired' });
  });

  it('новая выдача гасит старый токен того же вида', async () => {
    const uid = newUid();
    const first = await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'hero@example.com',
      nowMs: NOW,
    });
    const second = await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'hero@example.com',
      nowMs: NOW + 1000,
    });

    expect(
      await consumeEmailToken(first.token, 'verify', { nowMs: NOW + 2000 }),
    ).toEqual({ success: false, reason: 'invalid' });
    expect(
      await consumeEmailToken(second.token, 'verify', { nowMs: NOW + 2000 }),
    ).toMatchObject({ success: true, uid });
  });

  it('токен другого действия не подходит и гаснет после пяти попыток', async () => {
    const uid = newUid();
    const { token } = await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'hero@example.com',
      nowMs: NOW,
    });

    for (let i = 1; i < EMAIL_TOKEN_MAX_ATTEMPTS; i += 1) {
      expect(await consumeEmailToken(token, 'reset', { nowMs: NOW })).toEqual({
        success: false,
        reason: 'wrong_kind',
      });
    }
    expect(await consumeEmailToken(token, 'reset', { nowMs: NOW })).toEqual({
      success: false,
      reason: 'wrong_kind',
    });
    // Пятая попытка удалила запись: даже правильный вид больше не подходит.
    expect(await consumeEmailToken(token, 'verify', { nowMs: NOW })).toEqual({
      success: false,
      reason: 'invalid',
    });
  });

  it('токены разных uid и видов не мешают друг другу', async () => {
    const a = newUid();
    const b = newUid();
    const aVerify = await issueEmailToken({
      uid: a,
      kind: 'verify',
      email: 'a@example.com',
      nowMs: NOW,
    });
    const aReset = await issueEmailToken({
      uid: a,
      kind: 'reset',
      email: 'a@example.com',
      nowMs: NOW,
    });
    const bVerify = await issueEmailToken({
      uid: b,
      kind: 'verify',
      email: 'b@example.com',
      nowMs: NOW,
    });

    expect(
      await consumeEmailToken(aVerify.token, 'verify', { nowMs: NOW }),
    ).toMatchObject({ success: true, uid: a });
    expect(
      await consumeEmailToken(aReset.token, 'reset', { nowMs: NOW }),
    ).toMatchObject({ success: true, uid: a });
    expect(
      await consumeEmailToken(bVerify.token, 'verify', { nowMs: NOW }),
    ).toMatchObject({ success: true, uid: b });
  });

  it('revoke гасит по uid и виду', async () => {
    const uid = newUid();
    const verify = await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'hero@example.com',
      nowMs: NOW,
    });
    const reset = await issueEmailToken({
      uid,
      kind: 'reset',
      email: 'hero@example.com',
      nowMs: NOW,
    });

    expect(await revokeEmailTokensForUser(uid, 'verify')).toBe(1);
    expect(
      await consumeEmailToken(verify.token, 'verify', { nowMs: NOW }),
    ).toEqual({ success: false, reason: 'invalid' });
    expect(
      await consumeEmailToken(reset.token, 'reset', { nowMs: NOW }),
    ).toMatchObject({ success: true });
  });

  it('prune удаляет просроченные записи', async () => {
    const uid = newUid();
    await issueEmailToken({
      uid,
      kind: 'verify',
      email: 'hero@example.com',
      nowMs: NOW,
    });
    await issueEmailToken({
      uid,
      kind: 'reset',
      email: 'hero@example.com',
      nowMs: NOW,
    });

    expect(await pruneEmailTokens({ nowMs: NOW + 1000 })).toBe(0);
    // К этому моменту истекли оба: reset живёт 30 минут.
    expect(
      await pruneEmailTokens({ nowMs: NOW + EMAIL_VERIFY_TTL_MS + 1000 }),
    ).toBe(2);
  });

  it('отказывает на невалидных входных данных', async () => {
    await expect(
      issueEmailToken({
        uid: 'not-a-uid',
        kind: 'verify',
        email: 'hero@example.com',
      }),
    ).rejects.toThrow(/uid/);
    await expect(
      issueEmailToken({
        uid: newUid(),
        kind: 'verify',
        email: 'broken',
      }),
    ).rejects.toThrow(/email/);
  });
});
