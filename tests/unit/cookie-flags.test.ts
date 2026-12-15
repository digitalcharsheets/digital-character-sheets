import { describe, expect, it } from 'vitest';

import {
  buildCookieHeader,
  cookieSecureFlag,
  sessionCookieName,
} from '@/lib/security/cookie-flags';

/**
 * ─── LANDMARK: COOKIE FLAGS ────────────────────────────────────────────────
 * Один флаг `Secure` и одно правило префикса `__Host-` для сессии, 2fa, sudo
 * и языка. Публичный production должен остаться прежним, LAN — явно снять
 * оба признака; иначе cookie не отправится по HTTP.
 */

const production = { NODE_ENV: 'production' };

describe('cookieSecureFlag', () => {
  it('в production включает Secure по умолчанию', () => {
    expect(cookieSecureFlag(production)).toBe(true);
  });

  it('вне production Secure выключен', () => {
    expect(cookieSecureFlag({ NODE_ENV: 'development' })).toBe(false);
    expect(cookieSecureFlag({ NODE_ENV: 'test' })).toBe(false);
    expect(cookieSecureFlag({})).toBe(false);
  });

  it('DCS_LAN=1 снимает Secure даже в production', () => {
    expect(cookieSecureFlag({ ...production, DCS_LAN: '1' })).toBe(false);
  });

  it('DCS_COOKIE_INSECURE=1 остаётся ручным opt-out', () => {
    expect(cookieSecureFlag({ ...production, DCS_COOKIE_INSECURE: '1' })).toBe(
      false,
    );
  });

  it('DCS_LAN=1 сильнее случайного DCS_COOKIE_SECURE=1', () => {
    // Такой набор отклоняет env-валидация на старте; флаг всё равно не должен
    // выдать неотправляемую по HTTP cookie, если модуль вызвали напрямую.
    expect(
      cookieSecureFlag({
        ...production,
        DCS_LAN: '1',
        DCS_COOKIE_SECURE: '1',
      }),
    ).toBe(false);
  });

  it('DCS_COOKIE_SECURE=1 включает Secure в dev', () => {
    expect(cookieSecureFlag({ DCS_COOKIE_SECURE: '1' })).toBe(true);
  });

  it('значения, отличные от 1, не включают и не выключают флаг', () => {
    expect(cookieSecureFlag({ ...production, DCS_LAN: '0' })).toBe(true);
    expect(cookieSecureFlag({ ...production, DCS_COOKIE_INSECURE: '0' })).toBe(
      true,
    );
  });
});

describe('sessionCookieName', () => {
  it('в production даёт __Host- для всех подписанных cookie', () => {
    expect(sessionCookieName('dcs_session', production)).toBe(
      '__Host-dcs_session',
    );
    expect(sessionCookieName('dcs_2fa', production)).toBe('__Host-dcs_2fa');
    expect(sessionCookieName('dcs_sudo', production)).toBe('__Host-dcs_sudo');
  });

  it('в LAN и dev оставляет имя без префикса', () => {
    expect(
      sessionCookieName('dcs_session', { ...production, DCS_LAN: '1' }),
    ).toBe('dcs_session');
    expect(sessionCookieName('dcs_2fa', { ...production, DCS_LAN: '1' })).toBe(
      'dcs_2fa',
    );
    expect(sessionCookieName('dcs_sudo', { ...production, DCS_LAN: '1' })).toBe(
      'dcs_sudo',
    );
    expect(sessionCookieName('dcs_session', {})).toBe('dcs_session');
  });
});

describe('buildCookieHeader', () => {
  it('в production добавляет Secure и сохраняет атрибуты', () => {
    const header = buildCookieHeader(
      '__Host-dcs_session',
      'value',
      120,
      production,
    );
    expect(header).toBe(
      '__Host-dcs_session=value; Path=/; HttpOnly; SameSite=Lax; Max-Age=120; Secure',
    );
  });

  it('в LAN не добавляет Secure', () => {
    const header = buildCookieHeader('dcs_session', 'value', 0, {
      ...production,
      DCS_LAN: '1',
    });
    expect(header).toBe(
      'dcs_session=value; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    );
  });

  it('clear-заголовок сохраняет Max-Age=0 и не ломает имя', () => {
    const header = buildCookieHeader('dcs_session', '', 0, {
      ...production,
      DCS_LAN: '1',
    });
    expect(header).toContain('dcs_session=;');
    expect(header).toContain('Max-Age=0');
    expect(header).not.toContain('Secure');
  });
});
