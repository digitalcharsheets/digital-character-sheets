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
    expect(Object.keys(enTranslations)).toHaveLength(2202);
    expect(dictionaryHash(enTranslations)).toBe(
      'f84c98cf31c295f687957815e59e84f62fe048e3f25f2c5be8c125c0d46a6dc6',
    );
  });

  it('RU: тот же набор ключей и значений', () => {
    expect(Object.keys(ruTranslations)).toHaveLength(2202);
    expect(dictionaryHash(ruTranslations)).toBe(
      'b486b5660cff2685331c1649b5a03570c9e4a4edd2b25e54649bd27cb43e643f',
    );
  });
});
