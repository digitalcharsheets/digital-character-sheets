/**
 * sanitizeData и фильтрация секций: служебные и legacy-поля вычищаются на
 * любой глубине, поля D&D и Dark Heresy попадают в экспорт по своим флагам.
 */

import fs from 'node:fs';

import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';

import {
  DEFAULT_EXPORT_CONFIG,
  filterCharacterForExport,
  sanitizeData,
} from '@/lib/export-utils';

import { hasPlugin, makeCharacter } from '@tests/support';
import { allOff } from '@tests/support/export-fixtures';

// xlsx 0.20 в Node подхватывает fs только при CJS-загрузке; под vitest (ESM)
// детект не срабатывает, и writeFile/readFile уходят в браузерную ветку.
// Явно сообщаем библиотеке про node:fs — это нужно только тестам.
XLSX.set_fs(fs);

describe('sanitizeData', () => {
  it('обрезает пробелы в строках и ключах, не трогает числа/булевы/null', () => {
    const input = {
      ' name ': '  Ragnar  ',
      level: 3,
      alive: true,
      notes: null,
      nested: { ' x ': ' y ' },
    };
    expect(sanitizeData(input)).toEqual({
      name: 'Ragnar',
      level: 3,
      alive: true,
      notes: null,
      nested: { x: 'y' },
    });
  });

  it('выкидывает служебные и legacy-поля на любой глубине', () => {
    const input = {
      userId: 'user-x',
      'Document ID': 'users/x/characterSheets/y',
      gameSystem: 'Dungeons & Dragons',
      advancedPath: 'A',
      alternatePath: 'B',
      migratedFrom: 'firestore',
      migratedAt: '2026-11-08T19:42:47Z',
      migratedFromUid: '0bopfOtu5uV3zeC1I3rzLygaU5f1',
      originalFirebaseId: 'fb-1',
      email: 'legacy@example.test',
      _key: 'old',
      __page: 'p',
      __seq: 3,
      rev: 5,
      character: {
        userId: 'user-y',
        gameSystem: 'Old System',
        name: 'A',
        items: [{ userId: 'user-z', email: 'nested@example.test', name: 'B' }],
      },
    };

    expect(sanitizeData(input)).toEqual({
      character: { name: 'A', items: [{ name: 'B' }] },
    });
  });

  it('работает с массивами и примитивами', () => {
    expect(sanitizeData([' a ', ' b '])).toEqual(['a', 'b']);
    expect(sanitizeData('  text ')).toBe('text');
    expect(sanitizeData(42)).toBe(42);
  });
});

describe('filterCharacterForExport', () => {
  it('при всех выключенных флагах оставляет только id, systemId и schemaVersion', () => {
    const filtered = filterCharacterForExport(
      makeCharacter('dnd5e', { id: 'dnd-1', rev: 4 }) as any,
      allOff,
    );
    expect(filtered).toEqual({
      id: 'dnd-1',
      systemId: 'dnd5e',
      schemaVersion: 4,
    });
  });

  it('базовая информация, статы и боевые поля D&D попадают в экспорт', () => {
    const filtered = filterCharacterForExport(
      makeCharacter('dnd5e', {
        name: 'Ragnar Testborn',
        characterClass: 'Fighter',
        race: 'Human',
        hitPoints: { current: 24, max: 28 },
        armorClass: 17,
        proficiencyBonus: 2,
      }) as any,
      DEFAULT_EXPORT_CONFIG,
    );

    expect(filtered.name).toBe('Ragnar Testborn');
    expect(filtered.characterClass).toBe('Fighter');
    expect((filtered as any).race).toBe('Human');
    expect(filtered.stats).toBeDefined();
    expect((filtered as any).hitPoints).toEqual({ current: 24, max: 28 });
    expect((filtered as any).armorClass).toBe(17);
    // Бонус мастерства — часть профиля, не теряется при переносе.
    expect((filtered as any).proficiencyBonus).toBe(2);
    // Служебные поля не экспортируются
    expect((filtered as any).userId).toBeUndefined();
  });

  it('для Dark Heresy берёт поля своей системы', () => {
    const filtered = filterCharacterForExport(
      makeCharacter('dh1', {
        name: 'Acolyte Vex',
        careerPath: 'Adept',
        homeWorld: 'Hive World',
        wounds: { current: 10, max: 10, notes: '' },
      }) as any,
      DEFAULT_EXPORT_CONFIG,
    );

    expect(filtered.name).toBe('Acolyte Vex');
    expect((filtered as any).careerPath).toBe('Adept');
    expect((filtered as any).homeWorld).toBe('Hive World');
    expect((filtered as any).wounds).toEqual({
      current: 10,
      max: 10,
      notes: '',
    });
    expect((filtered as any).race).toBeUndefined();
    // Поля данных прежних версий не уходят в файл даже из непереэкспортированного листа.
    const exported = filtered as Record<string, unknown>;
    expect(exported.gameSystem).toBeUndefined();
    expect(exported.advancedPath).toBeUndefined();
    expect(exported.alternatePath).toBeUndefined();
  });

  // Сценарий 2-й редакции: без неё в сборке проверять нечего.
  it.runIf(hasPlugin('dh2'))(
    'не теряет поля DH v2: fatigue2nd, criticalConditions, customResources',
    () => {
      const dh = makeCharacter('dh2', {
        name: 'Acolyte Vex',
        fatigue2nd: { current: 1, notes: '' },
        criticalConditions: [{ id: 'c1', name: 'Broken arm', notes: 'right' }],
        customResources: [
          { id: 'r1', description: 'Ammo', current: 3, max: 10 },
        ],
      });
      type ExportedDh2 = {
        systemId?: string;
        gameSystem?: string;
        fatigue2nd?: { current: number; notes: string };
        criticalConditions?: Array<{ name: string }>;
        customResources?: Array<{ description: string }>;
      };
      const filtered = filterCharacterForExport(
        dh,
        DEFAULT_EXPORT_CONFIG,
      ) as ExportedDh2;

      expect(filtered.systemId).toBe('dh2');
      expect(filtered.gameSystem).toBeUndefined();
      expect(filtered.fatigue2nd).toEqual({ current: 1, notes: '' });
      expect(filtered.criticalConditions).toHaveLength(1);
      expect(filtered.criticalConditions?.[0].name).toBe('Broken arm');
      expect(filtered.customResources).toHaveLength(1);
      expect(filtered.customResources?.[0].description).toBe('Ammo');
    },
  );

  it('для удалённого плагина отдаёт переносимые поля без legacy-ключей', () => {
    const filtered = filterCharacterForExport(
      {
        systemId: 'removed-game',
        name: 'Осиротевший лист',
        notes: 'данные',
        rev: 3,
        userId: 'user-x',
        gameSystem: 'Old System',
        advancedPath: 'A',
        alternatePath: 'B',
        migratedFrom: 'firestore',
        migratedFromUid: 'fb-user',
        originalFirebaseId: 'fb-1',
        'Document ID': 'doc',
        _key: 'old',
        email: 'legacy@example.test',
      } as never,
      DEFAULT_EXPORT_CONFIG,
    );

    expect(filtered).toEqual({
      systemId: 'removed-game',
      name: 'Осиротевший лист',
      notes: 'данные',
    });
  });

  it('выключенные секции не попадают в результат', () => {
    const config = {
      ...DEFAULT_EXPORT_CONFIG,
      includeEquipment: false,
      includeNarrative: false,
    };
    const filtered = filterCharacterForExport(
      makeCharacter('dnd5e', { backstory: 'secret' }) as any,
      config,
    );

    expect((filtered as any).equipment).toBeUndefined();
    expect((filtered as any).backstory).toBeUndefined();
    expect(filtered.name).toBeDefined();
  });
});

describe('sanitizeData: prototype hardening', () => {
  it('отбрасывает __proto__/constructor/prototype в недоверенном JSON', () => {
    const input = JSON.parse(
      '{"name":"Герой","__proto__":{"polluted":true},"constructor":{"x":1},"prototype":{"y":2}}',
    ) as Record<string, unknown>;
    const clean = sanitizeData(input) as Record<string, unknown>;

    expect(clean).toEqual({ name: 'Герой' });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
