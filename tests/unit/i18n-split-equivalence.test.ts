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
    expect(Object.keys(enTranslations)).toHaveLength(2195);
    expect(dictionaryHash(enTranslations)).toBe(
      '4da6c1be624d6850373156278d80fc9e67ffbfb0cd3b7499553015d7eb5b4bc0',
    );
  });

  it('RU: тот же набор ключей и значений', () => {
    expect(Object.keys(ruTranslations)).toHaveLength(2195);
    expect(dictionaryHash(ruTranslations)).toBe(
      'ca4efb3ec571e168574d0f988a0551cd89aa48d7f3681bfa8e6d29ae9f291452',
    );
  });
});
