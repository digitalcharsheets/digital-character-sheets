import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { instanceConfigSchema } from '@/lib/config';

/**
 * ─── LANDMARK: INSTANCE CONFIG EXAMPLE ─────────────────────────────────────
 * `dcs.config.example.json` — единственный конфиг в git. Он обязан проходить
 * ту же схему, что и рабочий файл, и не содержать чужих реквизитов или
 * секретов: шаблон копируют на свой сервер как есть.
 */

const EXAMPLE = path.join(process.cwd(), 'dcs.config.example.json');

describe('dcs.config.example.json', () => {
  const raw = fs.readFileSync(EXAMPLE, 'utf8');

  it('валиден по схеме инстанс-конфига', () => {
    const parsed = instanceConfigSchema.safeParse(JSON.parse(raw));
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.instance.publicName).toBe('Digital Character Sheets');
    expect(parsed.data.instance.publicUrl).toBe('https://dcs.example.org');
    expect(parsed.data.legal.privacy.enabled).toBe(true);
    expect(parsed.data.legal.terms.enabled).toBe(false);
    expect(parsed.data.legal.operator.contactEmail).toBe(
      'operator@example.org',
    );
    expect(parsed.data.mail.enabled).toBe(false);
    expect(parsed.data.mail.transport).toBe('smtp');
    expect(parsed.data.mail.smtp.port).toBe(587);
    expect(parsed.data.mail.smtp.password).toBe('');
    expect(parsed.data.showcase).toEqual({ presentation: false, demo: false });
  });

  it('не содержит реквизитов и адресов конкретного инстанса', () => {
    expect(raw).not.toContain('thfree.ru');
    expect(raw).not.toContain('dcsheets.space');
    expect(raw).not.toContain('ruslan@');
  });

  it('не содержит секретов SMTP', () => {
    expect(raw).toMatch(/"password":\s*""/);
  });

  it('старый конфиг без необязательных блоков остаётся валидным', () => {
    const parsed = instanceConfigSchema.safeParse({});
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.instance.publicName).toBe('Digital Character Sheets');
    expect(parsed.data.legal.ageMinimum).toBe(16);
  });
});
