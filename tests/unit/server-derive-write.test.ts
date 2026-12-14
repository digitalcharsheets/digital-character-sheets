import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getGamePlugin } from '@/games/registry';
import {
  getCharacterFromServer,
  normalizeAllCharacters,
  saveCharacterToServer,
  updateCharacterOnServer,
} from '@/lib/characters';
import { getCharactersDir } from '@/lib/storage';

import {
  makeCharacter,
  readJson,
  removeDir,
  useTempDataDir,
} from '@tests/support';

/**
 * ─── LANDMARK: SERVER DERIVE ON WRITE ─────────────────────────────────────
 * Сервер авторитетен для производных значений: что бы ни прислал клиент, в
 * файле лежит согласованный лист. Startup-обход пересчитывает отставшие
 * производные только у листа текущей версии (с `.bak` и новым `rev`), а
 * старые версии не читаются и не переписываются: их переводит офлайн-скрипт
 * до запуска, preflight не пускает сервер.
 */

// uid — UUID: startup-обход работает только с боевыми каталогами (`isUid`).
const uid = '3f1c9a52-5b4e-4d3a-9f6e-1c2b3a4d5e6f';
let dataDir: string;
let previousFlag: string | undefined;

/** Редакция для проверок: одна на файл, чтобы не плодить игровые упоминания. */
const SYSTEM_ID = 'dnd5e';

/** Текущая версия схемы редакции из манифеста: тест не знает её номера. */
function currentSchemaVersion(): number {
  const version = getGamePlugin(SYSTEM_ID)?.manifest.schemaVersion;
  if (typeof version !== 'number') {
    throw new Error(`Плагин ${SYSTEM_ID} не зарегистрирован`);
  }
  return version;
}

/** Версия схемы ниже текущей: такой лист рантайм не поддерживает. */
function outdatedVersion(): number {
  return currentSchemaVersion() - 1;
}

beforeEach(() => {
  dataDir = useTempDataDir();
  previousFlag = process.env.DCS_SERVER_DERIVE;
  delete process.env.DCS_SERVER_DERIVE;
});

afterEach(() => {
  if (previousFlag === undefined) delete process.env.DCS_SERVER_DERIVE;
  else process.env.DCS_SERVER_DERIVE = previousFlag;
  removeDir(dataDir);
});

/** Согласованный по правилам лист: strength 20, level 5, мастерство +3. */
function sheet(overrides: Record<string, unknown> = {}) {
  return makeCharacter(SYSTEM_ID, {
    id: 'char-derive',
    userId: uid,
    level: 5,
    experiencePoints: 6500,
    proficiencyBonus: 99,
    stats: {
      strength: 20,
      dexterity: 10,
      constitution: 10,
      intelligence: 10,
      wisdom: 10,
      charisma: 10,
    },
    savingThrows: [
      { name: 'Strength', proficient: true, value: 0 },
      { name: 'Dexterity', proficient: false, value: 0 },
    ],
    skills: [
      {
        name: 'athletics',
        label: 'Athletics (Str)',
        proficient: true,
        expertise: false,
        value: 0,
      },
    ],
    ...overrides,
  });
}

function savedSheet(id = 'char-derive'): Record<string, any> {
  return readJson(path.join(getCharactersDir(uid), `${id}.json`)) as Record<
    string,
    any
  >;
}

describe('пересчёт производных при записи', () => {
  it('сохраняет согласованный лист, даже если клиент прислал мусор', async () => {
    await saveCharacterToServer(uid, sheet());

    const stored = savedSheet();
    expect(stored.proficiencyBonus).toBe(3);
    expect(
      stored.savingThrows.find((save: any) => save.name === 'Strength').value,
    ).toBe(8);
    expect(
      stored.savingThrows.find((save: any) => save.name === 'Dexterity').value,
    ).toBe(0);
    expect(stored.skills[0].value).toBe(8);
  });

  it('пересчитывает лист при обновлении и возвращает согласованный документ', async () => {
    await saveCharacterToServer(uid, sheet());
    const updated = await updateCharacterOnServer(uid, 'char-derive', {
      level: 9,
      experiencePoints: 48000,
    } as any);

    expect(updated?.proficiencyBonus).toBe(4);
    expect(savedSheet().proficiencyBonus).toBe(4);
    // Перезапись — это запись содержимого: создание дало 1, update — 2.
    expect(savedSheet().rev).toBe(2);
  });

  it('аварийный тормоз сохраняет лист как есть', async () => {
    process.env.DCS_SERVER_DERIVE = '0';
    await saveCharacterToServer(uid, sheet());
    expect(savedSheet().proficiencyBonus).toBe(99);
  });
});

describe('старые версии схемы и отставшие производные', () => {
  it('чтение листа старой версии не пересчитывает производные и не двигает rev', async () => {
    await saveCharacterToServer(uid, sheet());
    const file = path.join(getCharactersDir(uid), 'char-derive.json');
    // Лист старой версии с мусорными производными: рантайм такой файл не
    // нормализует и не «лечит», а отдаёт как есть.
    const raw = readJson(file) as Record<string, any>;
    raw.schemaVersion = outdatedVersion();
    raw.proficiencyBonus = 77;
    const rawText = JSON.stringify(raw);
    fs.writeFileSync(file, rawText, 'utf8');
    expect(fs.existsSync(`${file}.bak`)).toBe(false);

    const read = await getCharacterFromServer(uid, 'char-derive');
    expect(read?.schemaVersion).toBe(outdatedVersion());
    expect(read?.proficiencyBonus).toBe(77);
    // Чтение не пишет на диск — и не двигает `rev`.
    expect(read?.rev).toBe(1);
    expect(fs.readFileSync(file, 'utf8')).toBe(rawText);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('чтение неподдерживаемого листа без rev отдаёт числовой rev', async () => {
    await saveCharacterToServer(uid, sheet());
    const file = path.join(getCharactersDir(uid), 'char-derive.json');
    const raw = readJson(file) as Record<string, any>;
    raw.schemaVersion = outdatedVersion();
    delete raw.rev;
    const rawText = JSON.stringify(raw);
    fs.writeFileSync(file, rawText, 'utf8');

    const read = await getCharacterFromServer(uid, 'char-derive');
    expect(read?.rev).toBe(0);
    // Файл остаётся как был: `rev` не дописывается на диск.
    expect(fs.readFileSync(file, 'utf8')).toBe(rawText);
  });

  it('startup-обход пересчитывает отставшие производные у листа текущей версии', async () => {
    await saveCharacterToServer(uid, sheet());
    const file = path.join(getCharactersDir(uid), 'char-derive.json');
    const raw = readJson(file) as Record<string, any>;
    // Версия остаётся текущей: пересчёт производных не привязан к смене схемы.
    expect(raw.schemaVersion).toBe(currentSchemaVersion());
    raw.proficiencyBonus = 77;
    fs.writeFileSync(file, JSON.stringify(raw), 'utf8');

    const report = await normalizeAllCharacters();
    expect(report.derived).toBe(1);
    expect(report.updated).toBe(1);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);
    // `.bak` хранит версию до пересчёта, файл — уже согласованный лист.
    expect(
      (readJson(`${file}.bak`) as Record<string, any>).proficiencyBonus,
    ).toBe(77);
    const repaired = readJson(file) as Record<string, any>;
    expect(repaired.proficiencyBonus).toBe(3);
    // Перезапись содержимого — это запись, поэтому `rev` растёт.
    expect(repaired.rev).toBe(2);

    // Повторный прогон ничего не меняет: значение уже согласовано.
    const second = await normalizeAllCharacters();
    expect(second.derived).toBe(0);
    expect(second.updated).toBe(0);
    expect((readJson(file) as Record<string, any>).rev).toBe(2);
  });

  it('startup-обход не переписывает лист старой версии', async () => {
    await saveCharacterToServer(uid, sheet());
    const file = path.join(getCharactersDir(uid), 'char-derive.json');
    const raw = readJson(file) as Record<string, any>;
    raw.schemaVersion = outdatedVersion();
    raw.proficiencyBonus = 77;
    const rawText = JSON.stringify(raw);
    fs.writeFileSync(file, rawText, 'utf8');

    const report = await normalizeAllCharacters();
    expect(report.total).toBe(1);
    expect(report.derived).toBe(0);
    expect(report.updated).toBe(0);
    expect(report.issues.length).toBeGreaterThan(0);
    // Старый лист не трогаем: ни `.bak`, ни роста `rev`, ни пересчёта.
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).toBe(rawText);
  });
});
