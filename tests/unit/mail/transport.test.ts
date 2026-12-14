import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { instanceConfigSchema } from '@/lib/config';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { createMailTransport } from '@/lib/mail/transport';
import { getMailPreviewDir } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

function fileConfig() {
  const config = instanceConfigSchema.parse({
    instance: { publicUrl: 'http://127.0.0.1:3000' },
    mail: {
      enabled: true,
      transport: 'file',
      from: 'Digital Character Sheets <no-reply@example.org>',
    },
  });
  return getMailRuntimeConfig({
    config,
    env: { NODE_ENV: 'test' } as NodeJS.ProcessEnv,
    log: false,
  });
}

describe('file transport', () => {
  it('пишет .eml в mail/preview и не требует SMTP', async () => {
    const transport = createMailTransport(fileConfig());
    const result = await transport.send({
      to: 'Hero@Example.com',
      subject: 'Подтверждение адреса',
      text: 'Ссылка: https://dcs.example.org/verify-email#token=TEST-TOKEN',
      html: '<p>Ссылка: https://dcs.example.org/verify-email#token=TEST-TOKEN</p>',
    });

    expect(result.messageId.startsWith('file:')).toBe(true);
    const files = fs.readdirSync(getMailPreviewDir());
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/\.eml$/);
    const raw = fs.readFileSync(
      path.join(getMailPreviewDir(), files[0]),
      'utf8',
    );
    expect(raw).toContain('To: hero@example.com');
    expect(raw).toContain('Subject:');
    expect(raw.toLowerCase()).toContain('content-type: multipart/alternative');
    expect(raw).toContain('TEST-TOKEN');
    // writeTextAtomic: ни временных файлов, ни .bak рядом с превью.
    expect(files.some((name) => name.endsWith('.tmp'))).toBe(false);
    expect(files.some((name) => name.endsWith('.bak'))).toBe(false);
  });

  it('каждое письмо — отдельный .eml; .tmp/.bak не остаются', async () => {
    const transport = createMailTransport(fileConfig());
    const first = await transport.send({
      to: 'first@example.com',
      subject: 'Первое',
      text: 'one',
      html: '<p>one</p>',
    });
    const second = await transport.send({
      to: 'second@example.com',
      subject: 'Второе',
      text: 'two',
      html: '<p>two</p>',
    });

    expect(first.messageId).not.toBe(second.messageId);
    const files = fs.readdirSync(getMailPreviewDir()).sort();
    expect(files).toHaveLength(2);
    expect(files.every((name) => name.endsWith('.eml'))).toBe(true);
    expect(files.some((name) => name.endsWith('.tmp'))).toBe(false);
    expect(files.some((name) => name.endsWith('.bak'))).toBe(false);
    const bodies = files.map((name) =>
      fs.readFileSync(path.join(getMailPreviewDir(), name), 'utf8'),
    );
    expect(bodies.some((raw) => raw.includes('To: first@example.com'))).toBe(
      true,
    );
    expect(bodies.some((raw) => raw.includes('To: second@example.com'))).toBe(
      true,
    );
  });

  it('отклоняет CR/LF в заголовках и невалидного получателя', async () => {
    const transport = createMailTransport(fileConfig());

    await expect(
      transport.send({
        to: 'hero@example.com\r\nBcc: evil@example.org',
        subject: 'ok',
        text: 'x',
        html: '<p>x</p>',
      }),
    ).rejects.toThrow(/recipient/);

    await expect(
      transport.send({
        to: 'hero@example.com',
        subject: 'line\nbreak',
        text: 'x',
        html: '<p>x</p>',
      }),
    ).rejects.toThrow(/CR\/LF/);

    await expect(
      transport.send({
        to: 'not-an-email',
        subject: 'ok',
        text: 'x',
        html: '<p>x</p>',
      }),
    ).rejects.toThrow(/recipient/);
  });
});
