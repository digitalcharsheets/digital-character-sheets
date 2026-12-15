import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { instanceConfigSchema } from '@/lib/config';

/**
 * ─── LANDMARK: INSTANCE CONFIG PRIVATE EXAMPLE ─────────────────────────────
 * `dcs.config.private.example.json` — шаблон приватного LAN-инстанса для
 * доверенной домашней сети: политика и условия выключены, реквизиты оператора
 * пустые, почта выключена, `publicUrl` пуст. Файл обязан проходить ту же
 * схему, что и рабочий конфиг, и не содержать чужих реквизитов или секретов.
 */

const PRIVATE_EXAMPLE = path.join(
  process.cwd(),
  'dcs.config.private.example.json',
);

interface PrivateExampleJson {
  $comment?: string;
  legal?: {
    ageMinimum?: number;
  };
  mail?: {
    enabled?: boolean;
  };
}

describe('dcs.config.private.example.json', () => {
  const raw = fs.readFileSync(PRIVATE_EXAMPLE, 'utf8');
  const json = JSON.parse(raw) as PrivateExampleJson;

  it('валиден по схеме инстанс-конфига', () => {
    const parsed = instanceConfigSchema.safeParse(json);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    expect(parsed.data.instance.publicName).toBe('Digital Character Sheets');
    expect(parsed.data.instance.publicUrl).toBe('');
    expect(parsed.data.legal.privacy.enabled).toBe(false);
    expect(parsed.data.legal.terms.enabled).toBe(false);
    expect(parsed.data.legal.operator).toEqual({
      name: '',
      postalAddress: '',
      contactEmail: '',
      registryNumber: '',
    });
    expect(parsed.data.legal.ageMinimum).toBe(16);
    expect(parsed.data.hosting).toEqual({ provider: '', country: '' });
    expect(parsed.data.dev.allowedOrigins).toEqual(['localhost', '127.0.0.1']);
    expect(parsed.data.mail.enabled).toBe(false);
    expect(parsed.data.mail.transport).toBe('smtp');
    expect(parsed.data.mail.smtp.port).toBe(587);
    expect(parsed.data.mail.smtp.password).toBe('');
  });

  it('объясняет в $comment, что это доверенная LAN и данные у оператора', () => {
    expect(json.$comment).toBeTruthy();
    expect(json.$comment).toMatch(/LAN|локальн/i);
    expect(json.$comment).toMatch(/оператор/i);
    expect(json.$comment).toMatch(/доверенн/i);
  });

  it('не содержит реквизитов и адресов конкретного инстанса', () => {
    expect(raw).not.toContain('thfree.ru');
    expect(raw).not.toContain('dcsheets.space');
    expect(raw).not.toContain('ruslan@');
    expect(raw).not.toContain('operator@example.org');
    expect(raw).not.toContain('@');
  });

  it('не содержит секретов SMTP и включённой почты', () => {
    expect(raw).toMatch(/"password":\s*""/);
    expect(json.mail?.enabled).toBe(false);
  });
});
