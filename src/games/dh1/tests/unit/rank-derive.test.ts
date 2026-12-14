import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  rankForCharacter,
  resolveCharacterClass,
} from '@/games/dh1/dark-heresy-ranks';
import { createDh1Defaults } from '@/games/dh1/defaults';
import { deriveDh1 } from '@/games/dh1/derive';
import { buildDh1PortableJson } from '@/games/dh1/export';
import { DH1_SCHEMA_VERSION } from '@/games/dh1/schema-version';
import { dh1CardSummary } from '@/games/dh1/slots/card-summary';
import type { DH1Character } from '@/games/dh1/types';
import { getGameModule } from '@/games/registry';
import type { GameExportConfig } from '@/games/types';
import { normalizeAllCharacters } from '@/lib/characters';
import { translations } from '@/lib/i18n/translations';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * ─── LANDMARK: DH1 DERIVED RANK ───────────────────────────────────────────
 * Ранг и класс — производные от карьеры, опыта и выбранных путей. Сохранённый
 * `rank` — снимок создания, поэтому шапка, карточка, экспорт и Excel считают
 * его живьём, а `derive` пересчитывает при сохранении и на старте.
 *
 * Ключевой regression-кейс: лист Adept с 2200 опыта и сохранённым `Scholar`
 * обязан показывать `Inditor` — именно так расходились шапка и блок опыта.
 */

const EXPORT_ALL: GameExportConfig = {
  includeBasicInfo: true,
  includeStats: true,
  includeCombat: true,
  includeEquipment: true,
  includeInventory: true,
  includeSpells: true,
  includeNarrative: true,
  includeProgression: true,
  includeCompanions: true,
  includeQuestLog: true,
  includeCustomHouseRules: true,
};

const SCRIBE = 'dh1/core/rank/adept-scribe';
const SCHOLAR = 'dh1/core/rank/adept-scholar';
const CHIRURGEON = 'dh1/core/rank/adept-chirurgeon';
const COMPTROLLER = 'dh1/core/rank/adept-comptroller';

function sheet(overrides: Record<string, unknown> = {}): DH1Character {
  return {
    ...createDh1Defaults({ careerPath: 'Adept' }),
    id: 'dh1-rank-fixture',
    userId: 'user-test',
    totalExpSpent: 2200,
    rank: 'Scholar',
    ...overrides,
  } as DH1Character;
}

describe('DH1: актуальный ранг по опыту', () => {
  it('идёт по порогам карьеры', () => {
    expect(rankForCharacter({ careerPath: 'Adept', totalExpSpent: 0 })).toBe(
      'Archivist',
    );
    expect(rankForCharacter({ careerPath: 'Adept', totalExpSpent: 900 })).toBe(
      'Scrivener',
    );
    expect(rankForCharacter({ careerPath: 'Adept', totalExpSpent: 2200 })).toBe(
      'Inditor',
    );
    expect(
      rankForCharacter({ careerPath: 'Guardsman', totalExpSpent: 7500 }),
    ).toBe('Veteran');
  });

  it('выбор развилки ведёт по выбранной ветке, а невалидный игнорируется', () => {
    expect(
      rankForCharacter({
        careerPath: 'Adept',
        totalExpSpent: 6500,
        rankChoices: { [SCHOLAR]: COMPTROLLER },
      }),
    ).toBe('Comptroller');
    expect(
      rankForCharacter({
        careerPath: 'Adept',
        totalExpSpent: 2200,
        rankChoices: { [SCRIBE]: 'нет-такого-узла' },
      }),
    ).toBe('Inditor');
  });

  it('альтернативный Chirurgeon заменяет Inditor только до 3000', () => {
    const chirurgeon = { [SCRIBE]: CHIRURGEON };
    expect(
      rankForCharacter({
        careerPath: 'Adept',
        totalExpSpent: 2500,
        rankChoices: chirurgeon,
      }),
    ).toBe('Chirurgeon');
    expect(
      rankForCharacter({
        careerPath: 'Adept',
        totalExpSpent: 3200,
        rankChoices: chirurgeon,
      }),
    ).toBe('Scholar');
  });

  it('выбор из чужой карьеры игнорируется', () => {
    expect(
      rankForCharacter({
        careerPath: 'Imperial Psyker',
        totalExpSpent: 2500,
        rankChoices: {
          'dh1/core/rank/imperial-psyker-aspirant':
            'dh1/core/rank/imperial-psyker-savant-militant',
        },
      }),
    ).toBe('Savant Militant');
    expect(
      rankForCharacter({
        careerPath: 'Imperial Psyker',
        totalExpSpent: 2500,
        rankChoices: { [SCHOLAR]: COMPTROLLER },
      }),
    ).toBe('Aspirant');
    expect(
      rankForCharacter({
        careerPath: 'Scum',
        totalExpSpent: 6500,
        rankChoices: { [SCHOLAR]: COMPTROLLER },
      }),
    ).toBe('Rogue');
  });

  it('лист без известной карьеры сохраняет сохранённый ранг', () => {
    expect(rankForCharacter({ rank: 'Acolyte' })).toBe('Acolyte');
    expect(
      rankForCharacter({ careerPath: 'Неизвестная карьера', rank: 'Custom' }),
    ).toBe('Custom');
    expect(rankForCharacter(null)).toBe('');
  });

  it('класс — карьера; без карьеры остаётся сохранённый', () => {
    expect(
      resolveCharacterClass({ careerPath: 'Adept', characterClass: 'Acolyte' }),
    ).toBe('Adept');
    expect(resolveCharacterClass({ characterClass: 'Acolyte' })).toBe(
      'Acolyte',
    );
    expect(resolveCharacterClass({})).toBe('');
  });
});

describe('DH1: derive пересчитывает ранг и класс', () => {
  it('2200 опыта Adept: Scholar → Inditor, класс — карьера', () => {
    const next = deriveDh1(sheet());
    expect(next.rank).toBe('Inditor');
    expect(next.characterClass).toBe('Adept');
  });

  it('идемпотентен', () => {
    const once = deriveDh1(sheet());
    const twice = deriveDh1(once);
    expect(twice).toEqual(once);
  });

  it('не создаёт поля у листа без карьеры и ранга', () => {
    const draft = { skills: [] } as unknown as DH1Character;
    const next = deriveDh1(draft);
    expect('rank' in next).toBe(false);
    expect('characterClass' in next).toBe(false);
  });

  it('ранг без карьеры сохраняется', () => {
    const draft = {
      ...createDh1Defaults(),
      rank: 'Acolyte',
      characterClass: 'Acolyte',
    } as DH1Character;
    const next = deriveDh1(draft);
    expect(next.rank).toBe('Acolyte');
    expect(next.characterClass).toBe('Acolyte');
  });
});

describe('DH1: ранг в карточке и экспорте', () => {
  it('карточка показывает ранг по опыту, а не снимок', () => {
    const t = (key: string) => translations.en[key] ?? key;
    const result = dh1CardSummary(sheet(), t);
    expect(result.text).toBe('Inditor Adept');
  });

  it('JSON-экспорт несёт вычисленные rank и characterClass', () => {
    const json = buildDh1PortableJson(sheet(), EXPORT_ALL);
    expect(json.rank).toBe('Inditor');
    expect(json.characterClass).toBe('Adept');
    expect(json.careerPath).toBe('Adept');
  });
});

describe('DH1: baseline и startup-обход', () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = useTempDataDir();
  });

  afterEach(() => {
    delete process.env.DCS_DATA_DIR;
    removeDir(dataDir);
  });

  it('модуль объявляет baseline-версию 11 без цепочки миграций', () => {
    const gameModule = getGameModule('dh1');
    expect(gameModule?.schemaVersion).toBe(11);
    expect(DH1_SCHEMA_VERSION).toBe(11);
    expect('migrations' in (gameModule ?? {})).toBe(false);
  });

  it('стартовая нормализация не переписывает лист старой версии', async () => {
    const uid = '33333333-3333-4333-8333-333333333333';
    const charsDir = path.join(dataDir, 'users', uid, 'characters');
    fs.mkdirSync(charsDir, { recursive: true });
    const file = path.join(charsDir, 'dh-rank.json');
    const raw = JSON.stringify(
      {
        ...createDh1Defaults({
          careerPath: 'Adept',
          totalExpSpent: 2200,
        }),
        id: 'dh-rank',
        userId: uid,
        name: 'Adept Vex',
        schemaVersion: 7,
        rank: 'Scholar',
      },
      null,
      2,
    );
    fs.writeFileSync(file, raw, 'utf8');

    const report = await normalizeAllCharacters();
    expect(report.updated).toBe(0);
    expect(report.issues.join(' ')).toContain('ниже минимальной');
    expect(fs.readFileSync(file, 'utf8')).toBe(raw);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });

  it('стартовая нормализация чинит неполный лист текущей версии', async () => {
    const uid = '44444444-4444-4444-8444-444444444444';
    const charsDir = path.join(dataDir, 'users', uid, 'characters');
    fs.mkdirSync(charsDir, { recursive: true });
    const file = path.join(charsDir, 'dh-current.json');
    const raw = {
      ...createDh1Defaults({ careerPath: 'Adept', totalExpSpent: 2200 }),
      id: 'dh-current',
      userId: uid,
      name: 'Adept Vex',
    } as Record<string, unknown>;
    delete raw.experienceLog;
    delete raw.rankChoices;
    fs.writeFileSync(file, JSON.stringify(raw, null, 2), 'utf8');

    const report = await normalizeAllCharacters();
    expect(report.updated).toBe(1);

    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(stored.schemaVersion).toBe(DH1_SCHEMA_VERSION);
    expect(stored.rankChoices).toEqual({});
    expect(stored.experienceLog).toEqual([]);
    expect(fs.existsSync(`${file}.bak`)).toBe(true);

    const second = await normalizeAllCharacters();
    expect(second).toMatchObject({ total: 1, updated: 0 });
  });

  it('лист без карьеры сохраняет сохранённый ранг после startup', async () => {
    const uid = '55555555-5555-4555-8555-555555555555';
    const charsDir = path.join(dataDir, 'users', uid, 'characters');
    fs.mkdirSync(charsDir, { recursive: true });
    const file = path.join(charsDir, 'dh-nocareer.json');
    fs.writeFileSync(
      file,
      JSON.stringify(
        {
          ...createDh1Defaults(),
          id: 'dh-nocareer',
          userId: uid,
          name: 'Acolyte',
          rank: 'Acolyte',
          characterClass: 'Acolyte',
        },
        null,
        2,
      ),
      'utf8',
    );

    await normalizeAllCharacters();
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(stored.rank).toBe('Acolyte');
    expect(stored.characterClass).toBe('Acolyte');
  });
});
