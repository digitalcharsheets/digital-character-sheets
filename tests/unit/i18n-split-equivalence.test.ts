import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { enTranslations } from '@/lib/i18n/translations.en';
import { ruTranslations } from '@/lib/i18n/translations.ru';

/**
 * ─── LANDMARK: I18N SPLIT EQUIVALENCE ─────────────────────────────────────
 * Словари разрезаны по доменам (`src/lib/i18n/translations/*`), но контракт
 * не меняется: набор ключей и каждое значение остаются прежними. Хэши сняты
 * с монолитных `translations.en.ts`/`.ru.ts` до разрезания; любая потеря
 * домена, переименование ключа или правка строки роняет тест.
 */

function dictionaryHash(dictionary: Record<string, string>): string {
  const entries = Object.keys(dictionary)
    .sort()
    .map((key) => [key, dictionary[key]]);
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

describe('i18n: словари не изменились после split по доменам', () => {
  it('EN: тот же набор ключей и значений', () => {
    expect(Object.keys(enTranslations)).toHaveLength(1695);
    expect(dictionaryHash(enTranslations)).toBe(
      '34a79787082f68a37ad447d0371f2735ccde66e557cadadf04fa6988a8ae8acb',
    );
  });

  it('RU: тот же набор ключей и значений', () => {
    expect(Object.keys(ruTranslations)).toHaveLength(1695);
    expect(dictionaryHash(ruTranslations)).toBe(
      '4077409abe6c784c100ade36aa4c21289161a03192d5f35aabc4d2bb33b0ed50',
    );
  });
});
