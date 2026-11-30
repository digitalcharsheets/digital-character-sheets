import { describe, expect, it } from 'vitest';

import { instanceConfigSchema } from '@/lib/config';
import { getMailRuntimeConfig } from '@/lib/mail/config';

const ENV = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;

const VALID_MAIL = {
  enabled: true,
  transport: 'smtp' as const,
  from: 'Digital Character Sheets <no-reply@example.org>',
  bounceTo: 'bounces@example.org',
  smtp: {
    host: 'mail.example.org',
    port: 587,
    user: 'dcs@example.org',
    password: 'test-password',
  },
};

function config(
  mail: Record<string, unknown>,
  publicUrl = 'https://dcs.example.org',
) {
  return instanceConfigSchema.parse({
    instance: { publicUrl },
    mail,
  });
}

describe('mail runtime config', () => {
  it('по умолчанию почта выключена', () => {
    const runtime = getMailRuntimeConfig({
      config: instanceConfigSchema.parse({}),
      env: ENV,
      log: false,
    });
    expect(runtime.enabled).toBe(false);
    expect(runtime.available).toBe(false);
    expect(runtime.reason).toBe('disabled');
  });

  it('включённая, но неполная почта недоступна без падения', () => {
    const runtime = getMailRuntimeConfig({
      config: config({ enabled: true }),
      env: ENV,
      log: false,
    });
    expect(runtime.available).toBe(false);
    expect(runtime.reason).toBe('bad_from');
  });

  it('полный конфиг доступен, publicUrl без хвостового слэша', () => {
    const runtime = getMailRuntimeConfig({
      config: config(VALID_MAIL, 'https://dcs.example.org/'),
      env: ENV,
      log: false,
    });
    expect(runtime.available).toBe(true);
    expect(runtime.publicUrl).toBe('https://dcs.example.org');
    expect(runtime.smtp.host).toBe('mail.example.org');
  });

  it('DCS_PUBLIC_URL — fallback, HTTPS обязателен', () => {
    const fallback = getMailRuntimeConfig({
      config: config(VALID_MAIL, ''),
      env: { ...ENV, DCS_PUBLIC_URL: 'https://x.example' },
      log: false,
    });
    expect(fallback.available).toBe(true);
    expect(fallback.publicUrl).toBe('https://x.example');

    expect(
      getMailRuntimeConfig({
        config: config(VALID_MAIL, ''),
        env: { ...ENV, DCS_PUBLIC_URL: 'http://x.example' },
        log: false,
      }).reason,
    ).toBe('bad_public_url');

    const loopback = getMailRuntimeConfig({
      config: config(VALID_MAIL, 'http://127.0.0.1:3000'),
      env: ENV,
      log: false,
    });
    expect(loopback.available).toBe(true);

    expect(
      getMailRuntimeConfig({
        config: config(VALID_MAIL, 'http://127.0.0.1:3000'),
        env: { ...ENV, NODE_ENV: 'production' },
        log: false,
      }).reason,
    ).toBe('bad_public_url');

    expect(
      getMailRuntimeConfig({
        config: config(VALID_MAIL, 'not a url'),
        env: ENV,
        log: false,
      }).reason,
    ).toBe('bad_public_url');
  });

  it('file-транспорт разрешён только вне production', () => {
    const fileMail = { ...VALID_MAIL, transport: 'file' as const };
    expect(
      getMailRuntimeConfig({ config: config(fileMail), env: ENV, log: false })
        .available,
    ).toBe(true);
    const runtime = getMailRuntimeConfig({
      config: config(fileMail),
      env: { ...ENV, NODE_ENV: 'production' },
      log: false,
    });
    expect(runtime.available).toBe(false);
    expect(runtime.reason).toBe('file_in_production');
  });

  it('проверяет From и bounceTo на CR/LF и валидность', () => {
    for (const from of [
      'DCS <no-reply@example.org>\r\nBcc: evil@example.org',
      'not-an-email',
      '',
    ]) {
      const runtime = getMailRuntimeConfig({
        config: config({ ...VALID_MAIL, from }),
        env: ENV,
        log: false,
      });
      expect(runtime.reason).toBe('bad_from');
    }

    const badBounce = getMailRuntimeConfig({
      config: config({ ...VALID_MAIL, bounceTo: 'broken' }),
      env: ENV,
      log: false,
    });
    expect(badBounce.reason).toBe('bad_bounce_to');
  });

  it('SMTP без хоста или с половинной авторизацией недоступен', () => {
    const noHost = getMailRuntimeConfig({
      config: config({ ...VALID_MAIL, smtp: { ...VALID_MAIL.smtp, host: '' } }),
      env: ENV,
      log: false,
    });
    expect(noHost.reason).toBe('smtp_incomplete');

    const halfAuth = getMailRuntimeConfig({
      config: config({
        ...VALID_MAIL,
        smtp: { ...VALID_MAIL.smtp, password: '' },
      }),
      env: ENV,
      log: false,
    });
    expect(halfAuth.reason).toBe('smtp_auth_incomplete');
  });

  it('разрешает SMTP без авторизации (relay по IP)', () => {
    const runtime = getMailRuntimeConfig({
      config: config({
        ...VALID_MAIL,
        smtp: { ...VALID_MAIL.smtp, user: '', password: '' },
      }),
      env: ENV,
      log: false,
    });
    expect(runtime.available).toBe(true);
  });
});
