import { describe, expect, it } from 'vitest';

import {
  isChapterId,
  isLocationId,
  newChapterId,
  newLocationId,
} from '@/lib/storage/shared';

/**
 * ─── LANDMARK: CHAPTER/LOCATION IDS ───────────────────────────────────────
 * id глав и локаций живут в `party.json` и не собираются в путь файла, но
 * формат обязан быть строгим и отличимым от `sc_`/`p_`/чужих префиксов.
 */
describe('id глав и локаций', () => {
  it('генерирует ch_/loc_ + 10 Crockford и принимает только свой формат', () => {
    for (let index = 0; index < 20; index += 1) {
      const chapter = newChapterId();
      const location = newLocationId();
      expect(isChapterId(chapter)).toBe(true);
      expect(isLocationId(location)).toBe(true);
      expect(isChapterId(location)).toBe(false);
      expect(isLocationId(chapter)).toBe(false);
      expect(isChapterId('ch_0000000001')).toBe(true);
      expect(isLocationId('loc_0000000001')).toBe(true);
    }
  });

  it('отклоняет мусор, нижний регистр тела и чужие префиксы', () => {
    for (const value of [
      'ch_',
      'ch_123',
      'ch_000000000i',
      'ch_000000000l',
      'CH_0000000001',
      'sc_0000000001',
      'loc_0000000001',
      null,
      42,
    ]) {
      expect(isChapterId(value), String(value)).toBe(false);
    }
    expect(isLocationId('p_0000000001')).toBe(false);
    expect(isLocationId('loc_0000000000')).toBe(true);
  });
});
