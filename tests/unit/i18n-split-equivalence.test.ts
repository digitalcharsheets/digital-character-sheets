import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { enTranslations } from '@/lib/i18n/translations.en';
import { ruTranslations } from '@/lib/i18n/translations.ru';

/**
 * ─── LANDMARK: I18N SPLIT EQUIVALENCE ─────────────────────────────────────
 * Словари разрезаны по доменам (`src/lib/i18n/translations/*`), но контракт
 * не меняется: набор ключей и каждое значение остаются прежними. Хэши сняты
 * с монолитных `translations.en.ts`/`.ru.ts` до разрезания и обновлены один
 * раз при смене контракта SDK 2.0 (`common.done` вместо
 * `showEditButtons`/`hideEditButtons`); любая другая потеря домена,
 * переименование ключа или правка строки роняет тест.
 */

function dictionaryHash(dictionary: Record<string, string>): string {
  const entries = Object.keys(dictionary)
    .sort()
    .map((key) => [key, dictionary[key]]);
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

describe('i18n: словари не изменились после split по доменам', () => {
  it('EN: тот же набор ключей и значений', () => {
    expect(Object.keys(enTranslations)).toHaveLength(1694);
    expect(dictionaryHash(enTranslations)).toBe(
      '15f234bc07bebb19282c2a1dba96574c77249793f43e6f844db39162b330312a',
    );
  });

  it('RU: тот же набор ключей и значений', () => {
    expect(Object.keys(ruTranslations)).toHaveLength(1694);
    expect(dictionaryHash(ruTranslations)).toBe(
      '9aee05cd5b5a77592b2cff3b5562f23f698ef2040cb1f66b3fc67e57bc33b25a',
    );
  });
});
