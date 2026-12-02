/**
 * Инициалы профиля: до двух первых букв слов (`QA Agent` → `QA`). Одно слово
 * даёт одну букву, пустая строка — пустую строку (тогда UI показывает иконку).
 * Используется только для отображения; роль и доступ по-прежнему с сервера.
 */
export function userInitials(displayName?: string | null): string {
  const words = (displayName ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';

  const first = Array.from(words[0])[0] ?? '';
  const second = words.length > 1 ? (Array.from(words[1])[0] ?? '') : '';
  return (first + second).toLocaleUpperCase();
}
