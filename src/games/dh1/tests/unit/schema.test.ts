import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDh1Defaults } from '@/games/dh1/defaults';
import { dh1CharacterSchema } from '@/games/dh1/schema';
import { DH1_SCHEMA_VERSION } from '@/games/dh1/schema-version';
import type { DH1Character } from '@/games/dh1/types';
import {
  normalizeAllCharacters,
  normalizeCharacterRecord,
  type NormalizeCharactersReport,
} from '@/lib/characters';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * ─── LANDMARK: DH1 CHARACTER SCHEMA TESTS ────────────────────────────────
 * Baseline: нормализация принимает только лист текущей версии. Старые листы
 * не переписываются (их переводит офлайн-скрипт), будущие — тоже. Startup-
 * обход чинит неполный лист текущей версии и пишет `.bak`.
 *
 * Проверки 1e живут рядом с редакцией: паритет с dh2 здесь не
 * проверяется, свой лист редакция проверяет сама.
 */
function currentDh1(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dh1-current-fixture',
    userId: 'user-test',
    ...createDh1Defaults(overrides),
    name: 'Acolyte Vex',
    ...overrides,
  } as unknown as Record<string, unknown>;
}

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  delete process.env.DCS_DATA_DIR;
  removeDir(dataDir);
});

describe('character schema: текущая версия', () => {
  it('experienceLog принимает штраф (отрицательный cost)', () => {
    const draft = currentDh1({
      experienceLog: [
        {
          id: 'xp-penalty',
          label: 'Penalty',
          cost: -50,
          createdAt: '2026-11-23T00:00:00.000Z',
          kind: 'award',
        },
      ],
    });
    expect(() => dh1CharacterSchema.parse(draft)).not.toThrow();
  });

  it('пророчество и пол хранятся как есть: нормализация их не переписывает', () => {
    const raw = currentDh1({
      divination: 'mutationWithout',
      divinationEffect: 'minorMutation',
      identity: { gender: 'male' },
      notes: 'Заметка игрока',
    });
    const { character, issues } = normalizeCharacterRecord(raw);
    const dh = character as unknown as DH1Character;

    expect(issues).toEqual([]);
    expect(dh.divination).toBe('mutationWithout');
    expect(dh.divinationEffect).toBe('minorMutation');
    expect(dh.identity?.gender).toBe('male');
    expect(dh.notes).toBe('Заметка игрока');
    expect(character.schemaVersion).toBe(DH1_SCHEMA_VERSION);
  });

  it('неизвестное кастомное пророчество сохраняется без предупреждений', () => {
    const raw = currentDh1({
      divination: 'Knowledge is power, guard it well.',
      divinationEffect: '+3 Intelligence.',
    });
    const { character, issues } = normalizeCharacterRecord(raw);
    const dh = character as unknown as DH1Character;

    expect(dh.divination).toBe('Knowledge is power, guard it well.');
    expect(dh.divinationEffect).toBe('+3 Intelligence.');
    expect(issues).toEqual([]);
  });

  it('идемпотентна: второй проход ничего не меняет', () => {
    const first = normalizeCharacterRecord(
      currentDh1({ divination: 'darkDreams', divinationEffect: 'insanity2' }),
    );
    const second = normalizeCharacterRecord(
      first.character as unknown as Record<string, unknown>,
    );
    expect(second.changed).toBe(false);
    expect(second.issues).toEqual([]);
    expect((second.character as unknown as DH1Character).divination).toBe(
      'darkDreams',
    );
  });

  it('лист без systemId не нормализуется и не помечается редакцией', () => {
    const raw = currentDh1();
    delete raw.systemId;
    const result = normalizeCharacterRecord(raw);
    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('нет systemId');
    expect(
      (result.character as unknown as Record<string, unknown>).systemId,
    ).toBeUndefined();
  });

  it('лист чужого плагина не нормализуется', () => {
    const raw = currentDh1({ systemId: 'missing-plugin' });
    const result = normalizeCharacterRecord(raw);
    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('не установлен');
  });
});

describe('startup-обход: только текущая версия', () => {
  it('чинит неполный лист текущей версии и пишет .bak', async () => {
    const uid = '11111111-1111-4111-8111-111111111111';
    const charsDir = path.join(dataDir, 'users', uid, 'characters');
    fs.mkdirSync(charsDir, { recursive: true });
    const file = path.join(charsDir, 'dh-1.json');
    const raw = currentDh1({
      divination: 'sinsHidden',
      divinationEffect: 'corruption3',
    });
    delete raw.experienceLog;
    delete raw.rankChoices;
    delete raw.conditions;
    fs.writeFileSync(file, JSON.stringify(raw, null, 2), 'utf8');

    const first: NormalizeCharactersReport = await normalizeAllCharacters();
    expect(first).toMatchObject({ total: 1, updated: 1, issues: [] });
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(stored.schemaVersion).toBe(DH1_SCHEMA_VERSION);
    expect(stored.experienceLog).toEqual([]);
    expect(stored.rankChoices).toEqual({});
    expect(stored.conditions).toEqual([]);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);

    const second = await normalizeAllCharacters();
    expect(second).toMatchObject({ total: 1, updated: 0, issues: [] });
  });

  it('лист старой версии не переписывается и попадает в issues', async () => {
    const uid = '22222222-2222-4222-8222-222222222222';
    const charsDir = path.join(dataDir, 'users', uid, 'characters');
    fs.mkdirSync(charsDir, { recursive: true });
    const file = path.join(charsDir, 'dh-old.json');
    const raw = JSON.stringify(
      currentDh1({ schemaVersion: DH1_SCHEMA_VERSION - 1 }),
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
    const uid = '33333333-3333-4333-8333-333333333333';
    const charsDir = path.join(dataDir, 'users', uid, 'characters');
    fs.mkdirSync(charsDir, { recursive: true });
    const file = path.join(charsDir, 'future.json');
    const raw = JSON.stringify(
      currentDh1({ schemaVersion: DH1_SCHEMA_VERSION + 1 }),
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
