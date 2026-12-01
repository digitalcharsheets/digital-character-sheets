import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getEmailOtpFile } from '@/lib/data-dir';
import { newUid } from '@/lib/ids';
import {
  EMAIL_OTP_TTL_MS,
  issueEmailOtpCode,
  revokeEmailOtpCode,
  verifyEmailOtpCode,
} from '@/lib/security/email-otp-store';

import { readJson, removeDir, useTempDataDir } from '@tests/support';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const BINDING = 'contact-and-password-hash';

describe('хранилище кодов email-OTP', () => {
  it('выдаёт шесть цифр и хранит только хэш', async () => {
    const uid = newUid();
    const issued = await issueEmailOtpCode(uid, BINDING, NOW);

    expect(issued.code).toMatch(/^\d{6}$/);
    expect(Date.parse(issued.expiresAt)).toBe(NOW + EMAIL_OTP_TTL_MS);

    const raw = fs.readFileSync(getEmailOtpFile(), 'utf8');
    expect(raw).not.toContain(issued.code);
    const stored = readJson<{ codes: Record<string, unknown> }>(
      getEmailOtpFile(),
    );
    expect(Object.keys(stored.codes)).toEqual([uid]);
    expect(stored.codes[uid]).toMatchObject({ attempts: 0 });
  });

  it('принимает код один раз', async () => {
    const uid = newUid();
    const issued = await issueEmailOtpCode(uid, BINDING, NOW);

    expect(
      await verifyEmailOtpCode(uid, issued.code, BINDING, NOW + 1000),
    ).toBe('ok');
    // Повтор того же кода: записи уже нет.
    expect(
      await verifyEmailOtpCode(uid, issued.code, BINDING, NOW + 2000),
    ).toBe('missing');
  });

  it('просроченный код не принимается и вычищается', async () => {
    const uid = newUid();
    const issued = await issueEmailOtpCode(uid, BINDING, NOW);

    expect(
      await verifyEmailOtpCode(
        uid,
        issued.code,
        BINDING,
        NOW + EMAIL_OTP_TTL_MS - 1,
      ),
    ).toBe('ok');

    const second = await issueEmailOtpCode(uid, BINDING, NOW);
    expect(
      await verifyEmailOtpCode(
        uid,
        second.code,
        BINDING,
        NOW + EMAIL_OTP_TTL_MS + 1,
      ),
    ).toBe('expired');
    const stored = readJson<{ codes: Record<string, unknown> }>(
      getEmailOtpFile(),
    );
    expect(stored.codes[uid]).toBeUndefined();
  });

  it('удаляет код после пяти неверных попыток', async () => {
    const uid = newUid();
    const issued = await issueEmailOtpCode(uid, BINDING, NOW);
    const wrong = issued.code === '000000' ? '111111' : '000000';

    // Пять попыток — требование, а не деталь реализации: четвёртая ещё
    // отвечает «неверный код», пятая уже удаляет код.
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      expect(await verifyEmailOtpCode(uid, wrong, BINDING, NOW + attempt)).toBe(
        'invalid',
      );
    }
    expect(await verifyEmailOtpCode(uid, wrong, BINDING, NOW + 5)).toBe(
      'too_many_attempts',
    );
    // Даже верный код после лимита не подходит: кода больше нет.
    expect(
      await verifyEmailOtpCode(uid, issued.code, BINDING, NOW + 60_000),
    ).toBe('missing');
  });

  it('новый код гасит старый', async () => {
    const uid = newUid();
    const first = await issueEmailOtpCode(uid, BINDING, NOW);
    const second = await issueEmailOtpCode(uid, BINDING, NOW + 1000);

    expect(await verifyEmailOtpCode(uid, first.code, BINDING, NOW + 2000)).toBe(
      'invalid',
    );
    expect(
      await verifyEmailOtpCode(uid, second.code, BINDING, NOW + 2001),
    ).toBe('ok');
  });

  it('мусор в поле не тратит попытки', async () => {
    const uid = newUid();
    const issued = await issueEmailOtpCode(uid, BINDING, NOW);

    // Пять значений неверного формата — больше, чем лимит попыток. Если бы
    // формат проверялся после файла, код был бы уже удалён.
    for (const garbage of ['abc', '12345', '1234567', '', '1 2 3']) {
      expect(await verifyEmailOtpCode(uid, garbage, BINDING, NOW)).toBe(
        'invalid',
      );
    }
    expect(await verifyEmailOtpCode(uid, issued.code, BINDING, NOW + 10)).toBe(
      'ok',
    );
  });

  it('отзыв удаляет код, повторный отзыв — false', async () => {
    const uid = newUid();
    const issued = await issueEmailOtpCode(uid, BINDING, NOW);

    expect(await revokeEmailOtpCode(uid)).toBe(true);
    expect(await revokeEmailOtpCode(uid)).toBe(false);
    expect(await verifyEmailOtpCode(uid, issued.code, BINDING, NOW + 10)).toBe(
      'missing',
    );
  });

  it('коды разных пользователей не пересекаются', async () => {
    const first = newUid();
    const second = newUid();
    const a = await issueEmailOtpCode(first, BINDING, NOW);
    const b = await issueEmailOtpCode(second, BINDING, NOW);

    expect(await verifyEmailOtpCode(second, a.code, BINDING, NOW + 5)).toBe(
      a.code === b.code ? 'ok' : 'invalid',
    );
    if (a.code !== b.code) {
      expect(await verifyEmailOtpCode(second, b.code, BINDING, NOW + 6)).toBe(
        'ok',
      );
    }
  });

  it('битый файл читается как пустой', async () => {
    const uid = newUid();
    await issueEmailOtpCode(uid, BINDING, NOW);
    fs.writeFileSync(getEmailOtpFile(), '{ "codes": "broken" }');

    const issued = await issueEmailOtpCode(uid, BINDING, NOW + 10);
    expect(await verifyEmailOtpCode(uid, issued.code, BINDING, NOW + 20)).toBe(
      'ok',
    );
  });
});
