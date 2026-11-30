import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { instanceConfigSchema } from '@/lib/config';
import { getMailPreviewDir } from '@/lib/data-dir';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { createMailTransport } from '@/lib/mail/transport';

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
    const raw = fs.readFileSync(
      path.join(getMailPreviewDir(), files[0]),
      'utf8',
    );
    expect(raw).toContain('To: hero@example.com');
    expect(raw).toContain('Subject:');
    expect(raw.toLowerCase()).toContain('content-type: multipart/alternative');
    expect(raw).toContain('TEST-TOKEN');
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
