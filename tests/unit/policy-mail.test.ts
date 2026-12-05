import { describe, expect, it } from 'vitest';

import { buildPrivacyPolicy } from '@/lib/legal/privacy';

/**
 * ─── LANDMARK: POLICY ↔ MAIL FLAG ──────────────────────────────────────────
 * Почтовый канал — опция инстанса (`mail.enabled`). Политика обязана совпадать
 * с фактом в обеих локалях: описывать обработку адреса там, где почта выключена,
 * и молчать о ней там, где включена, одинаково плохо.
 */

const ctx = {
  operatorName: '',
  postalAddress: '',
  contactEmail: 'operator@example.org',
  registryNumber: '',
  hostingProvider: '',
  hostingCountry: 'RU',
  ageMinimum: 16,
};

const render = (language: 'ru' | 'en', mailEnabled: boolean) =>
  buildPrivacyPolicy(language, { ...ctx, mailEnabled });

describe('политика и почтовый канал', () => {
  it('выключенная почта: обработки адреса в тексте нет (обе локали)', () => {
    const ru = render('ru', false);
    const en = render('en', false);

    expect(ru).toContain('E-mail мы не запрашиваем');
    expect(ru).not.toContain('Почтовый контакт');
    expect(ru).not.toContain('SMTP');
    expect(en).toContain('We do not ask for an e-mail address');
    expect(en).not.toContain('Mail contact');
    expect(en).not.toContain('SMTP');
  });

  it('включённая почта: обработка описана в обеих локалях', () => {
    const ru = render('ru', true);
    const en = render('en', true);

    expect(ru).toContain('**Почтовый контакт.**');
    expect(ru).toContain('SMTP');
    expect(ru).toContain('почтовый контакт и одноразовые токены');
    expect(en).toContain('**Mail contact.**');
    expect(en).toContain('SMTP');
    expect(en).toContain('the mail contact and one-time tokens');
    expect(en).not.toContain('We do not ask for an e-mail address');
  });

  it('локали не оставляют неразвёрнутых подстановок', () => {
    for (const language of ['ru', 'en'] as const) {
      for (const mailEnabled of [true, false]) {
        const text = render(language, mailEnabled);
        expect(text).not.toContain('${');
        expect(text).not.toContain('undefined');
      }
    }
  });
});
