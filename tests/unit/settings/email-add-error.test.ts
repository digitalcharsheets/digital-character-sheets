import { describe, expect, it } from 'vitest';

import {
  clampCooldownSeconds,
  emailAddError,
  retryAfterSeconds,
} from '@/lib/settings/email-add-error';

const FALLBACK_COOLDOWN_SECONDS = 60;
const MAX_COOLDOWN_SECONDS = 24 * 60 * 60;

describe('emailAddError', () => {
  it.each([
    ['invalid_password', 'settings.emailAddInvalidPassword', 'password'],
    ['totp_invalid', 'settings.emailAddTotpInvalid', 'code'],
    ['totp_unavailable', 'settings.emailAddTotpUnavailable', null],
    ['rate_limited', 'settings.emailAddRateLimited', null],
    ['email_unavailable', 'settings.emailAddAddressTaken', 'email'],
    ['email_exists', 'settings.emailAddExists', null],
    ['mail_enqueue_failed', 'settings.emailAddMailFailed', null],
    ['invalid_email', 'settings.emailAddInvalidAddress', 'email'],
    ['mail_disabled', 'settings.emailDisabled', null],
    ['mail_unavailable', 'settings.emailUnavailable', null],
  ] as const)('%s → %s (фокус: %s)', (reason, key, field) => {
    expect(emailAddError(reason)).toEqual({ key, field });
  });

  it('неизвестная причина даёт общий текст без фокуса', () => {
    expect(emailAddError('something_new')).toEqual({
      key: 'settings.emailAddFailed',
      field: null,
    });
    expect(emailAddError(undefined)).toEqual({
      key: 'settings.emailAddFailed',
      field: null,
    });
    expect(emailAddError(429)).toEqual({
      key: 'settings.emailAddFailed',
      field: null,
    });
  });

  it('не путает причину с полем прототипа', () => {
    expect(emailAddError('toString')).toEqual({
      key: 'settings.emailAddFailed',
      field: null,
    });
  });
});

describe('retryAfterSeconds', () => {
  it('берёт секунды из Retry-After', () => {
    expect(retryAfterSeconds('45')).toBe(45);
    expect(retryAfterSeconds('1')).toBe(1);
  });

  it('без заголовка или с мусором возвращает штатные 60 секунд', () => {
    expect(retryAfterSeconds(null)).toBe(FALLBACK_COOLDOWN_SECONDS);
    expect(retryAfterSeconds(undefined)).toBe(FALLBACK_COOLDOWN_SECONDS);
    expect(retryAfterSeconds('')).toBe(FALLBACK_COOLDOWN_SECONDS);
    expect(retryAfterSeconds('0')).toBe(FALLBACK_COOLDOWN_SECONDS);
    expect(retryAfterSeconds('-5')).toBe(FALLBACK_COOLDOWN_SECONDS);
    expect(retryAfterSeconds('soon')).toBe(FALLBACK_COOLDOWN_SECONDS);
  });

  it('не даёт отсчитывать больше суток', () => {
    expect(retryAfterSeconds('999999')).toBe(MAX_COOLDOWN_SECONDS);
  });
});

describe('clampCooldownSeconds', () => {
  it('принимает положительное число секунд', () => {
    expect(clampCooldownSeconds(45)).toBe(45);
    expect(clampCooldownSeconds(1.9)).toBe(1);
  });

  it('отбраковывает пустое и нечисловое значение', () => {
    expect(clampCooldownSeconds(undefined)).toBe(FALLBACK_COOLDOWN_SECONDS);
    expect(clampCooldownSeconds(0)).toBe(FALLBACK_COOLDOWN_SECONDS);
    expect(clampCooldownSeconds(Number.NaN)).toBe(FALLBACK_COOLDOWN_SECONDS);
    expect(clampCooldownSeconds('30')).toBe(FALLBACK_COOLDOWN_SECONDS);
  });

  it('не даёт отсчитывать больше суток', () => {
    expect(clampCooldownSeconds(999999)).toBe(MAX_COOLDOWN_SECONDS);
  });
});
