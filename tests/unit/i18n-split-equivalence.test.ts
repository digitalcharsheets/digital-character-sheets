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
    expect(Object.keys(enTranslations)).toHaveLength(2109);
    expect(dictionaryHash(enTranslations)).toBe(
      '7673fe136c6a7ce337a0bb42a5a8376276aa2bc297cdcb7e4471bb5f1f90a8d4',
    );
  });

  it('RU: тот же набор ключей и значений', () => {
    expect(Object.keys(ruTranslations)).toHaveLength(2109);
    expect(dictionaryHash(ruTranslations)).toBe(
      '81debc9298fcf64a5f447837872f15d813a7166b36eae4ea2cccffe715be5295',
    );
  });
});
