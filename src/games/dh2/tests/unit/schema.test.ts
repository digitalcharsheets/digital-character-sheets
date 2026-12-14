import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDh2Defaults } from '@/games/dh2/defaults';
import { DH2_SCHEMA_VERSION } from '@/games/dh2/schema-version';
import type { DH2Character } from '@/games/dh2/types';
import {
  normalizeAllCharacters,
  normalizeCharacterRecord,
} from '@/lib/characters';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * ─── LANDMARK: DH2 CHARACTER SCHEMA TESTS ────────────────────────────────
 * Baseline: нормализация принимает только лист текущей версии. Пророчество
 * 2e — стабильный id строки 2-9; неизвестное значение не переписывается.
 * Старые листы не переписываются, startup-обход чинит неполный лист текущей
 * версии и пишет `.bak`.
 *
 * Проверки 2e живут рядом с редакцией: свой лист редакция проверяет сама.
 */
let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  delete process.env.DCS_DATA_DIR;
  removeDir(dataDir);
});

function currentDh2(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...createDh2Defaults({ name: 'Текущий' }),
    id: 'dh2-current',
    userId: 'user-test',
    ...overrides,
  };
}

describe('character schema: текущая версия', () => {
  it('divination — id строки 2-9; нормализация его не переписывает', () => {
    const raw = currentDh2({ divination: 'd100-10' });
    const { character, issues } = normalizeCharacterRecord(raw);
    const dh = character as unknown as DH2Character;

    expect(issues).toEqual([]);
    expect(character.schemaVersion).toBe(DH2_SCHEMA_VERSION);
    expect(dh.divination).toBe('d100-10');
  });

  it('идемпотентна: второй проход ничего не меняет', () => {
    const first = normalizeCharacterRecord(
      currentDh2({ divination: 'd100-50' }),
    );
    const second = normalizeCharacterRecord(
      first.character as unknown as Record<string, unknown>,
    );
    expect(second.changed).toBe(false);
    expect((second.character as unknown as DH2Character).divination).toBe(
      'd100-50',
    );
  });

  it('сохраняет неизвестное кастомное пророчество как есть', () => {
    const { character, issues } = normalizeCharacterRecord(
      currentDh2({ divination: 'Knowledge is power, guard it well.' }),
    );
    const dh = character as unknown as DH2Character;

    expect(dh.divination).toBe('Knowledge is power, guard it well.');
    expect(issues).toEqual([]);
  });

  it('лист без systemId не нормализуется', () => {
    const raw = currentDh2();
    delete raw.systemId;
    const result = normalizeCharacterRecord(raw);
    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('нет systemId');
  });

  it('лист старой версии не нормализуется и не переписывается', () => {
    const raw = currentDh2({ schemaVersion: 8 });
    const result = normalizeCharacterRecord(raw);
    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('ниже минимальной');
    expect(
      (result.character as unknown as Record<string, unknown>).schemaVersion,
    ).toBe(8);
  });
});

describe('startup-обход: только текущая версия', () => {
  it('чинит неполный лист текущей версии и пишет .bak', async () => {
    const uid = '33333333-3333-4333-8333-333333333333';
    const charsDir = path.join(dataDir, 'users', uid, 'characters');
    fs.mkdirSync(charsDir, { recursive: true });
    const file = path.join(charsDir, 'dh-2.json');
    const draft = currentDh2({ divination: 'd100-10' });
    delete draft.conditions;
    delete draft.experienceLog;
    fs.writeFileSync(file, JSON.stringify(draft, null, 2), 'utf8');

    const first = await normalizeAllCharacters();
    expect(first).toMatchObject({ total: 1, updated: 1, issues: [] });
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(stored.schemaVersion).toBe(DH2_SCHEMA_VERSION);
    expect(stored.conditions).toEqual([]);
    expect(stored.experienceLog).toEqual([]);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);

    const second = await normalizeAllCharacters();
    expect(second).toMatchObject({ total: 1, updated: 0, issues: [] });
  });

  it('старый файл не переписывается и попадает в issues', async () => {
    const uid = '44444444-4444-4444-8444-444444444444';
    const charsDir = path.join(dataDir, 'users', uid, 'characters');
    fs.mkdirSync(charsDir, { recursive: true });
    const file = path.join(charsDir, 'dh-old.json');
    const raw = JSON.stringify(
      currentDh2({ schemaVersion: DH2_SCHEMA_VERSION - 1 }),
      null,
      2,
    );
    fs.writeFileSync(file, raw, 'utf8');

    const report = await normalizeAllCharacters();
    expect(report.updated).toBe(0);
    expect(report.issues.join(' ')).toContain('ниже минимальной');
    expect(fs.readFileSync(file, 'utf8')).toBe(raw);
  });

  it('не перезаписывает файл с более новой версией схемы', async () => {
    const uid = '55555555-5555-4555-8555-555555555555';
    const charsDir = path.join(dataDir, 'users', uid, 'characters');
    fs.mkdirSync(charsDir, { recursive: true });
    const file = path.join(charsDir, 'future.json');
    const raw = JSON.stringify(
      currentDh2({ schemaVersion: DH2_SCHEMA_VERSION + 1 }),
      null,
      2,
    );
    fs.writeFileSync(file, raw, 'utf8');

    const report = await normalizeAllCharacters();
    expect(report.updated).toBe(0);
    expect(report.issues.join(' ')).toContain('новее поддерживаемой');
    expect(fs.readFileSync(file, 'utf8')).toBe(raw);
  });
});
