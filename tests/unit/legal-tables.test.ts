import { describe, expect, it } from 'vitest';

import { buildPrivacyPolicy, PRIVACY_VERSION } from '@/lib/legal/privacy';
import { buildTerms, TERMS_VERSION } from '@/lib/legal/terms';

/**
 * ─── LANDMARK: LEGAL ↔ TABLES ──────────────────────────────────────────────
 * Фича «Стол мастера» добавила совместный доступ, GM-заметки, журнал и
 * публичную bearer-ссылку экрана. Политика и условия обязаны называть эти
 * данные, получателей и сроки в обеих локалях — и не утверждать «никто
 * больше данных не получает».
 */

const ctx = {
  operatorName: '',
  postalAddress: '',
  contactEmail: 'operator@example.org',
  registryNumber: '',
  hostingProvider: '',
  hostingCountry: 'RU',
  ageMinimum: 16,
  mailEnabled: false,
};

describe('политика описывает столы и публичный экран', () => {
  it('ru: категории данных, получатели и сроки названы', () => {
    const ru = buildPrivacyPolicy('ru', ctx);

    expect(ru).toContain('**Столы.**');
    expect(ru).toContain('заметки мастера');
    expect(ru).toContain('ссылк');
    expect(ru).toContain('участники стола');
    expect(ru).toContain('экран стола');
    expect(ru).toContain('14 дней');
    expect(ru).not.toContain('Другим лицам данные не передаются');
  });

  it('en: категории данных, получатели и сроки названы', () => {
    const en = buildPrivacyPolicy('en', ctx);

    expect(en).toContain('**Tables.**');
    expect(en).toContain('GM');
    expect(en).toContain('screen link');
    expect(en).toContain('members of a table');
    expect(en).toContain('14 days');
    expect(en).not.toContain('No one else receives the data');
  });

  it('версия политики — дата новой редакции', () => {
    expect(PRIVACY_VERSION).toBe('2026-12-12');
  });
});

describe('условия описывают столы и публичный экран', () => {
  it('ru: раздел про столы и экран есть', () => {
    const ru = buildTerms('ru', ctx);
    expect(ru).toContain('## Столы и публичный экран');
    expect(ru).toContain('грант');
    expect(ru).toContain('Ссылка на экран стола — секрет');
  });

  it('en: раздел про столы и экран есть', () => {
    const en = buildTerms('en', ctx);
    expect(en).toContain('## Tables and the public screen');
    expect(en).toContain('grant');
    expect(en).toContain('bearer secret');
  });

  it('версия условий — дата новой редакции', () => {
    expect(TERMS_VERSION).toBe('2026-12-12');
  });
});
