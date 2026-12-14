import { describe, expect, it } from 'vitest';

import { createDh1Defaults } from '@/games/dh1/defaults';
import { DH1_SCHEMA_VERSION } from '@/games/dh1/schema-version';
import { getGameModule } from '@/games/registry';
import { normalizeCharacterRecord } from '@/lib/characters';

import rawManifest from '../../plugin.json';

/**
 * ─── LANDMARK: DH1 SCHEMA VERSION TESTS ──────────────────────────────────
 * Baseline DH1: версия формата 11 — минимальная читаемая рантаймом. Лист
 * текущей версии нормализуется идемпотентно; лист старой версии не
 * нормализуется и не переписывается (его переводит офлайн-скрипт до запуска
 * приложения).
 */

describe('DH1: baseline версии схемы', () => {
  it('версия 11 согласована между модулем, манифестом и константой', () => {
    expect(DH1_SCHEMA_VERSION).toBe(11);
    expect(getGameModule('dh1')?.schemaVersion).toBe(11);
    expect(rawManifest.schemaVersion).toBe(11);
    expect(rawManifest.migrations).toEqual([]);
  });

  it('лист текущей версии нормализуется идемпотентно', () => {
    const raw = {
      ...createDh1Defaults({ careerPath: 'Adept' }),
      id: 'dh1-current-fixture',
      userId: 'user-test',
      name: 'Acolyte Vex',
    };
    const first = normalizeCharacterRecord(raw);
    expect(first.supported).toBe(true);
    expect(first.issues).toEqual([]);
    expect(first.character.schemaVersion).toBe(DH1_SCHEMA_VERSION);
    expect(first.character.systemId).toBe('dh1');
    expect(first.character.conditions).toEqual([]);

    const second = normalizeCharacterRecord(
      first.character as unknown as Record<string, unknown>,
    );
    expect(second.changed).toBe(false);
  });

  it('лист старой версии оставляется без изменений с issue', () => {
    const old = {
      ...createDh1Defaults({ careerPath: 'Adept' }),
      id: 'dh1-old-fixture',
      userId: 'user-test',
      schemaVersion: 10,
    };
    const result = normalizeCharacterRecord(old);
    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('ниже минимальной 11');
    expect(
      (result.character as unknown as Record<string, unknown>).schemaVersion,
    ).toBe(10);
  });

  it('лист без schemaVersion считается старой версией', () => {
    const raw = {
      ...createDh1Defaults(),
      id: 'dh1-unversioned',
      userId: 'user-test',
    } as Record<string, unknown>;
    delete raw.schemaVersion;
    const result = normalizeCharacterRecord(raw);
    expect(result.supported).toBe(false);
    expect(result.issues.join(' ')).toContain('ниже минимальной');
  });
});

describe('создание dh1: пол, безумие, порча', () => {
  it('dh1 берёт значения из формы создания', () => {
    const draft = createDh1Defaults({
      name: 'A',
      gender: 'female',
      insanity: 3,
      corruption: 2,
    });
    expect(draft.identity?.gender).toBe('female');
    expect(draft.insanityPoints.total).toBe(3);
    expect(draft.corruptionPoints.total).toBe(2);
    expect(draft.experienceLog).toEqual([]);
  });
});
