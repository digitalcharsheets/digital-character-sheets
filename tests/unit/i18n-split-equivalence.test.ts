import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { enTranslations } from '@/lib/i18n/translations.en';
import { ruTranslations } from '@/lib/i18n/translations.ru';

/**
 * ─── LANDMARK: I18N SPLIT EQUIVALENCE ─────────────────────────────────────
 * Словари разрезаны по доменам (`src/lib/i18n/translations/*`), и хэши
 * фиксируют текущий контракт: набор ключей и каждое значение. Осознанная
 * правка словаря (новый ключ, смена текста) обновляет числа и хэши в том же
 * изменении; случайная потеря домена, переименование ключа или правка строки
 * роняет тест.
 */

function dictionaryHash(dictionary: Record<string, string>): string {
  const entries = Object.keys(dictionary)
    .sort()
    .map((key) => [key, dictionary[key]]);
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

describe('i18n: словари соответствуют зафиксированному контракту', () => {
  it('EN: тот же набор ключей и значений', () => {
    expect(Object.keys(enTranslations)).toHaveLength(2110);
    expect(dictionaryHash(enTranslations)).toBe(
      '4a576808bf67062e24a4dbc801ddde8cf99d4aefca2f76caa88e4ee1d5ed9286',
    );
  });

  it('RU: тот же набор ключей и значений', () => {
    expect(Object.keys(ruTranslations)).toHaveLength(2110);
    expect(dictionaryHash(ruTranslations)).toBe(
      'a2ac0b18855eacfa0aae2808c12e3e4a7f9bbca86cd51a3134af2935f3d7a770',
    );
  });
});
