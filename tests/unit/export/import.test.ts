/**
 * importCharacterFromJSON: принимает конверт 4.0 (лист, стол, бэкап) и старый
 * 3.0, чистит служебные поля, отклоняет старые и чужие форматы, не падает на
 * битом JSON.
 */

import fs from 'node:fs';

import { describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';

import { generatedPlugins } from '@/games/registry.generated';
import {
  DEFAULT_EXPORT_CONFIG,
  EXPORT_APP_NAME,
  importCharacterFromJSON,
} from '@/lib/export-utils';

import { makeCharacter } from '@tests/support';
import { fileOf, meta } from '@tests/support/export-fixtures';
import { makePortableTable } from '@tests/support/table-fixtures';

// xlsx 0.20 в Node подхватывает fs только при CJS-загрузке; под vitest (ESM)
// детект не срабатывает, и writeFile/readFile уходят в браузерную ветку.
// Явно сообщаем библиотеке про node:fs — это нужно только тестам.
XLSX.set_fs(fs);

describe('importCharacterFromJSON (dcs-export 4.0)', () => {
  it('принимает одиночный конверт и вычищает служебные поля', async () => {
    const result = await importCharacterFromJSON(
      fileOf({
        metadata: meta('character', { config: DEFAULT_EXPORT_CONFIG }),
        character: {
          ...makeCharacter('dnd5e', { name: 'Ragnar Testborn' }),
          userId: 'user-x',
          migratedFromUid: 'fb-1',
        },
      }),
    );

    expect(result.success).toBe(true);
    expect(result.kind).toBe('character');
    expect(result.data?.character.name).toBe('Ragnar Testborn');
    expect((result.data?.character as any).userId).toBeUndefined();
    expect((result.data?.character as any).migratedFromUid).toBeUndefined();
  });

  it('принимает бэкап нескольких персонажей', async () => {
    const result = await importCharacterFromJSON(
      fileOf({
        metadata: meta('backup', { account: 'petya' }),
        characters: [
          makeCharacter('dnd5e', { id: 'a' }),
          makeCharacter('dh1', { id: 'b' }),
        ],
      }),
    );

    expect(result.success).toBe(true);
    expect(result.kind).toBe('backup');
    expect(result.data).toBeUndefined();
    expect(result.batchData).toHaveLength(2);
    expect(result.batchData?.map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('предупреждает, если characterCount не совпадает с файлом', async () => {
    const result = await importCharacterFromJSON(
      fileOf({
        metadata: meta('backup', { characterCount: 99 }),
        characters: [makeCharacter('dnd5e', { id: 'a' })],
      }),
    );

    expect(result.success).toBe(true);
    expect(result.warnings?.join(' ')).toContain('99');
  });

  it('отклоняет старый конверт без format (совместимость не поддерживаем)', async () => {
    const result = await importCharacterFromJSON(
      fileOf({
        metadata: {
          appName: EXPORT_APP_NAME,
          version: '1.0',
          exportDate: 'x',
          config: {},
        },
        character: makeCharacter('dnd5e'),
      }),
    );

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/формат/i);
  });

  it('отклоняет старый бэкап-массив и голый лист', async () => {
    const array = await importCharacterFromJSON(
      fileOf([makeCharacter('dnd5e')]),
    );
    expect(array.success).toBe(false);
    expect(array.error).toMatch(/формат/i);

    const bare = await importCharacterFromJSON(fileOf(makeCharacter('dnd5e')));
    expect(bare.success).toBe(false);
    expect(bare.error).toMatch(/формат/i);
  });

  it('отклоняет чужое приложение и чужую версию формата', async () => {
    const foreign = await importCharacterFromJSON(
      fileOf({
        metadata: { ...meta('character'), appName: 'OtherApp' },
        character: makeCharacter('dnd5e'),
      }),
    );
    expect(foreign.success).toBe(false);
    expect(foreign.error).toMatch(/другим приложением/i);

    const newer = await importCharacterFromJSON(
      fileOf({
        metadata: { ...meta('character'), version: '5.0' },
        character: makeCharacter('dnd5e'),
      }),
    );
    expect(newer.success).toBe(false);
    expect(newer.error).toMatch(/версия формата/i);
  });

  it('принимает одиночный стол 4.0', async () => {
    const table = makePortableTable();
    const result = await importCharacterFromJSON(
      fileOf({ metadata: meta('table'), table }),
    );

    expect(result.success).toBe(true);
    expect(result.kind).toBe('table');
    expect(result.tables).toEqual([table]);
    expect(result.batchData).toBeUndefined();
    expect(result.warnings).toEqual([]);
  });

  it('принимает бэкап 4.0 с листами и столами', async () => {
    const result = await importCharacterFromJSON(
      fileOf({
        metadata: meta('backup', { account: 'petya', tableCount: 1 }),
        characters: [
          makeCharacter(generatedPlugins[0].manifest.id, { id: 'a' }),
        ],
        tables: [makePortableTable()],
      }),
    );

    expect(result.success).toBe(true);
    expect(result.kind).toBe('backup');
    expect(result.batchData).toHaveLength(1);
    expect(result.tables).toHaveLength(1);
    expect(result.tables?.[0].name).toBe('Стол мастера');
  });

  it('принимает бэкап 4.0 из одних столов', async () => {
    const result = await importCharacterFromJSON(
      fileOf({
        metadata: meta('backup', { characterCount: 0, tableCount: 1 }),
        characters: [],
        tables: [makePortableTable()],
      }),
    );

    expect(result.success).toBe(true);
    expect(result.batchData).toEqual([]);
    expect(result.tables).toHaveLength(1);
  });

  it('отклоняет битый стол целиком, а не теряет его молча', async () => {
    const broken = makePortableTable();
    broken.grants[0].mode = 'full' as never;
    const result = await importCharacterFromJSON(
      fileOf({ metadata: meta('table'), table: broken }),
    );

    expect(result.success).toBe(false);
    expect(result.reason).toBe('invalid_table');
    expect(result.error).toContain('mode');
  });

  it('отклоняет пустой бэкап и лист без имени', async () => {
    const empty = await importCharacterFromJSON(
      fileOf({
        metadata: meta('backup', { characterCount: 0 }),
        characters: [],
      }),
    );
    expect(empty.success).toBe(false);
    expect(empty.error).toMatch(/не содержит/i);

    const nameless = await importCharacterFromJSON(
      fileOf({
        metadata: meta('character'),
        character: { gameSystem: 'Dungeons & Dragons', name: '  ' },
      }),
    );
    expect(nameless.success).toBe(false);
    expect(nameless.error).toMatch(/имя/i);
  });

  it('отклоняет битый JSON, не падая', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await importCharacterFromJSON(fileOf('{ not json at all'));
    errorSpy.mockRestore();

    expect(result.success).toBe(false);
    expect(result.error).toContain('parse');
  });
});
