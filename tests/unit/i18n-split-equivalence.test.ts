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
    expect(Object.keys(enTranslations)).toHaveLength(2050);
    expect(dictionaryHash(enTranslations)).toBe(
      '8640ef65c68d35d4bc9f32a416902a2dc950406cfbf9899e319318f39651bb86',
    );
  });

  it('RU: тот же набор ключей и значений', () => {
    expect(Object.keys(ruTranslations)).toHaveLength(2050);
    expect(dictionaryHash(ruTranslations)).toBe(
      'a045a46817bbb43e4197ae6b61a68c07a4d72cdfefd61cfd80b82c8cfd202d19',
    );
  });
});
