import { describe, expect, it } from 'vitest';

import { normalizeEmail } from '@/lib/mail/address';

describe('normalizeEmail', () => {
  it('приводит регистр и обрезает внешние пробелы', () => {
    expect(normalizeEmail('  Hero@Example.COM ')).toBe('hero@example.com');
    expect(normalizeEmail('hero+sheets@example.com')).toBe(
      'hero+sheets@example.com',
    );
    expect(normalizeEmail("o'hara@example.com")).toBe("o'hara@example.com");
  });

  it('переводит IDN-домен в ASCII', () => {
    expect(normalizeEmail('hero@пример.рф')).toBe('hero@xn--e1afmkfd.xn--p1ai');
    expect(normalizeEmail('hero@ПРИМЕР.РФ')).toBe('hero@xn--e1afmkfd.xn--p1ai');
  });

  it('отклоняет CR/LF и пробелы внутри адреса', () => {
    expect(
      normalizeEmail('hero@example.com\r\nBcc: evil@example.org'),
    ).toBeNull();
    expect(
      normalizeEmail('hero@example.com\nBcc: evil@example.org'),
    ).toBeNull();
    expect(normalizeEmail('hero @example.com')).toBeNull();
    expect(normalizeEmail('hero@ example.com')).toBeNull();
    expect(normalizeEmail('hero@exa\tmple.com')).toBeNull();
  });

  it('требует ровно один @ и непустые части', () => {
    expect(normalizeEmail('hero')).toBeNull();
    expect(normalizeEmail('hero@')).toBeNull();
    expect(normalizeEmail('@example.com')).toBeNull();
    expect(normalizeEmail('a@b@example.com')).toBeNull();
  });

  it('проверяет домен: точка, метки, TLD', () => {
    expect(normalizeEmail('user@localhost')).toBeNull();
    expect(normalizeEmail('user@example..com')).toBeNull();
    expect(normalizeEmail('user@example.com.')).toBeNull();
    expect(normalizeEmail('user@-example.com')).toBeNull();
    expect(normalizeEmail('user@example.123')).toBeNull();
    expect(normalizeEmail('user@exa_mple.com')).toBeNull();
  });

  it('проверяет локальную часть', () => {
    expect(normalizeEmail('.user@example.com')).toBeNull();
    expect(normalizeEmail('user.@example.com')).toBeNull();
    expect(normalizeEmail('us..er@example.com')).toBeNull();
    expect(normalizeEmail('us er@example.com')).toBeNull();
    expect(normalizeEmail('user@exam ple.com')).toBeNull();
  });

  it('ограничивает длину', () => {
    const longLocal = 'a'.repeat(65);
    expect(normalizeEmail(`${longLocal}@example.com`)).toBeNull();
    expect(normalizeEmail(`${'a'.repeat(64)}@example.com`)).toBe(
      `${'a'.repeat(64)}@example.com`,
    );

    const longLabel = 'a'.repeat(64);
    expect(normalizeEmail(`user@${longLabel}.com`)).toBeNull();
  });

  it('не бросает на мусоре', () => {
    expect(normalizeEmail(undefined)).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
    expect(normalizeEmail(42)).toBeNull();
    expect(normalizeEmail({})).toBeNull();
    expect(normalizeEmail('')).toBeNull();
    expect(normalizeEmail('   ')).toBeNull();
  });
});
