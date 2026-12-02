import { describe, expect, it } from 'vitest';

import { userInitials } from '@/lib/user-initials';

describe('инициалы профиля', () => {
  it('берёт первые буквы двух слов', () => {
    expect(userInitials('QA Agent')).toBe('QA');
    expect(userInitials('Иван Петров')).toBe('ИП');
  });

  it('для одного слова оставляет одну букву', () => {
    expect(userInitials('Иван')).toBe('И');
  });

  it('игнорирует лишние пробелы и берёт только два слова', () => {
    expect(userInitials('  Анна   Мария   Иванова  ')).toBe('АМ');
  });

  it('возвращает пустую строку без имени', () => {
    expect(userInitials(undefined)).toBe('');
    expect(userInitials(null)).toBe('');
    expect(userInitials('   ')).toBe('');
  });

  it('сохраняет нелатинские буквы', () => {
    expect(userInitials('ёж Енот')).toBe('ЁЕ');
  });
});
