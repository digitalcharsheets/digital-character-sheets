/**
 * parseExportPayload: принимает конверт 4.0 (лист, стол, бэкап) и старый 3.0,
 * чистит служебные поля, отклоняет старые и чужие форматы. Сам импорт
 * (создание данных) — POST /api/import, см. api/import.test.ts.
 */

import { describe, expect, it } from 'vitest';

import { generatedPluginManifests } from '@/games/registry.manifests.generated';
import {
  DEFAULT_EXPORT_CONFIG,
  EXPORT_APP_NAME,
  parseExportPayload,
} from '@/lib/export-utils';

import { makeCharacter } from '@tests/support';
import { meta } from '@tests/support/export-fixtures';
import { makePortableTable } from '@tests/support/table-fixtures';

const parse = (content: unknown) => parseExportPayload(content);

describe('parseExportPayload (dcs-export 4.0)', () => {
  it('принимает одиночный конверт и вычищает служебные поля', () => {
    const parsed = parse({
      metadata: meta('character', { config: DEFAULT_EXPORT_CONFIG }),
      character: {
        ...makeCharacter('dnd5e', { name: 'Ragnar Testborn' }),
        userId: 'user-x',
        migratedFromUid: 'fb-1',
      },
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.kind).toBe('character');
    expect(parsed.characters[0].name).toBe('Ragnar Testborn');
    expect((parsed.characters[0] as any).userId).toBeUndefined();
    expect((parsed.characters[0] as any).migratedFromUid).toBeUndefined();
  });

  it('принимает бэкап нескольких персонажей', () => {
    const parsed = parse({
      metadata: meta('backup', { account: 'petya' }),
      characters: [
        makeCharacter('dnd5e', { id: 'a' }),
        makeCharacter('dh1', { id: 'b' }),
      ],
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.kind).toBe('backup');
    expect(parsed.characters.map((c) => c.id)).toEqual(['a', 'b']);
    expect(parsed.tables).toEqual([]);
  });

  it('принимает одиночный стол 4.0', () => {
    const table = makePortableTable();
    const parsed = parse({ metadata: meta('table'), table });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.kind).toBe('table');
    expect(parsed.tables).toEqual([table]);
    expect(parsed.characters).toEqual([]);
    expect(parsed.warnings).toEqual([]);
  });

  it('принимает бэкап 4.0 с листами и столами', () => {
    const parsed = parse({
      metadata: meta('backup', { account: 'petya', tableCount: 1 }),
      characters: [makeCharacter(generatedPluginManifests[0].id, { id: 'a' })],
      tables: [makePortableTable()],
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.characters).toHaveLength(1);
    expect(parsed.tables[0].name).toBe('Стол мастера');
  });

  it('принимает бэкап 4.0 из одних столов', () => {
    const parsed = parse({
      metadata: meta('backup', { characterCount: 0, tableCount: 1 }),
      characters: [],
      tables: [makePortableTable()],
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.characters).toEqual([]);
    expect(parsed.tables).toHaveLength(1);
  });

  it('отклоняет битый стол целиком, а не теряет его молча', () => {
    const broken = makePortableTable();
    broken.grants[0].mode = 'full' as never;
    const parsed = parse({ metadata: meta('table'), table: broken });

    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toBe('invalid_table');
    expect(parsed.error).toContain('mode');
  });

  it('предупреждает о расхождении characterCount и tableCount', () => {
    const parsed = parse({
      metadata: meta('backup', { characterCount: 99, tableCount: 9 }),
      characters: [makeCharacter('dnd5e', { id: 'a' })],
      tables: [makePortableTable()],
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.warnings).toEqual([
      {
        code: 'character_count_mismatch',
        params: { declared: 99, actual: 1 },
      },
      { code: 'table_count_mismatch', params: { declared: 9, actual: 1 } },
    ]);
  });

  it('отклоняет старый конверт без format (совместимость не поддерживаем)', () => {
    const parsed = parse({
      metadata: {
        appName: EXPORT_APP_NAME,
        version: '1.0',
        exportDate: 'x',
        config: {},
      },
      character: makeCharacter('dnd5e'),
    });

    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toMatch(/формат/i);
  });

  it('отклоняет старый бэкап-массив и голый лист', () => {
    const array = parse([makeCharacter('dnd5e')]);
    expect(array.ok).toBe(false);

    const bare = parse(makeCharacter('dnd5e'));
    expect(bare.ok).toBe(false);
  });

  it('отклоняет чужое приложение и чужую версию формата', () => {
    const foreign = parse({
      metadata: { ...meta('character'), appName: 'OtherApp' },
      character: makeCharacter('dnd5e'),
    });
    expect(foreign.ok).toBe(false);
    if (foreign.ok) return;
    expect(foreign.reason).toBe('foreign_app');

    const newer = parse({
      metadata: { ...meta('character'), version: '5.0' },
      character: makeCharacter('dnd5e'),
    });
    expect(newer.ok).toBe(false);
    if (newer.ok) return;
    expect(newer.error).toMatch(/версия формата/i);
  });

  it('отклоняет пустой бэкап и лист без имени', () => {
    const empty = parse({
      metadata: meta('backup', { characterCount: 0 }),
      characters: [],
    });
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.reason).toBe('empty');

    const nameless = parse({
      metadata: meta('character'),
      character: { gameSystem: 'Dungeons & Dragons', name: '  ' },
    });
    expect(nameless.ok).toBe(false);
    if (nameless.ok) return;
    expect(nameless.error).toMatch(/имя/i);
  });

  it('в 3.0 не бывает kind table: отказ', () => {
    const parsed = parse({
      metadata: { ...meta('table'), version: '3.0' },
      table: makePortableTable(),
    });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toBe('unsupported_version');
  });
});
