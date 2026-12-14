import { describe, expect, it } from 'vitest';

import { createDh2Defaults } from '@/games/dh2/defaults';
import { DH2_SCHEMA_VERSION } from '@/games/dh2/schema-version';
import { getGameModule } from '@/games/registry';
import { normalizeCharacterRecord } from '@/lib/characters';

import rawManifest from '../../plugin.json';

/**
 * ─── LANDMARK: DH2 SCHEMA VERSION TESTS ──────────────────────────────────
 * Baseline DH2: версия формата 9 — минимальная читаемая рантаймом. Лист
 * текущей версии нормализуется идемпотентно; лист старой версии не
 * нормализуется и не переписывается.
 */

describe('DH2: baseline версии схемы', () => {
  it('версия 9 согласована между модулем, манифестом и константой', () => {
    expect(DH2_SCHEMA_VERSION).toBe(9);
    expect(getGameModule('dh2')?.schemaVersion).toBe(9);
    expect(rawManifest.schemaVersion).toBe(9);
    expect(rawManifest.migrations).toEqual([]);
  });

  it('лист текущей версии нормализуется идемпотентно', () => {
    const raw = {
      ...createDh2Defaults({ name: 'Текущий' }),
      id: 'dh2-current-fixture',
      userId: 'user-test',
    };
    const first = normalizeCharacterRecord(raw);
    expect(first.supported).toBe(true);
    expect(first.issues).toEqual([]);
    expect(first.character.schemaVersion).toBe(DH2_SCHEMA_VERSION);
    expect(first.character.systemId).toBe('dh2');

    const second = normalizeCharacterRecord(
      first.character as unknown as Record<string, unknown>,
    );
    expect(second.changed).toBe(false);
  });

  it('лист старой версии оставляется без изменений с issue', () => {
    const old = {
      ...createDh2Defaults({ name: 'Старый' }),
      id: 'dh2-old-fixture',
      userId: 'user-test',
      schemaVersion: 8,
    };
    const result = normalizeCharacterRecord(old);
    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('ниже минимальной 9');
    expect(
      (result.character as unknown as Record<string, unknown>).schemaVersion,
    ).toBe(8);
  });
});

describe('создание dh2: пол, безумие, порча', () => {
  it('dh2 берёт значения из формы создания', () => {
    const draft = createDh2Defaults({
      name: 'B',
      gender: 'male',
      insanity: 4,
      corruption: 1,
    });
    expect(draft.gender).toBe('male');
    expect(draft.insanityPoints.total).toBe(4);
    expect(draft.corruptionPoints.total).toBe(1);
    expect(draft.experienceLog).toEqual([]);
  });
});
