/**
 * parseExportPayload: принимает конверт 5.x (лист, стол, бэкап), включая 5.2 с порталами, 5.1 с
 * главами/локациями и legacy 5.0 с папками, чистит
 * служебные и legacy-поля, отклоняет старые версии, старое имя приложения и
 * чужие форматы. Сам импорт (создание данных) — POST /api/import, см.
 * api/import.test.ts.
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
import {
  makeLayoutFields,
  makeLayoutScene as scene,
} from '@tests/support/portable-layout-fixtures';
import { makePortableTable } from '@tests/support/table-fixtures';

const parse = (content: unknown) => parseExportPayload(content);
const SYSTEM_ID = generatedPluginManifests[0].id;

describe('parseExportPayload (dcs-export 5.x)', () => {
  it('принимает одиночный конверт и вычищает служебные и legacy-поля', () => {
    const parsed = parse({
      metadata: meta('character', { config: DEFAULT_EXPORT_CONFIG }),
      character: {
        ...makeCharacter('dnd5e', { name: 'Ragnar Testborn' }),
        userId: 'user-x',
        rev: 4,
        gameSystem: 'Old System',
        advancedPath: 'A',
        alternatePath: 'B',
        migratedFrom: 'firestore',
        migratedAt: '2026-11-08T19:42:47Z',
        migratedFromUid: 'fb-1',
        originalFirebaseId: 'fb-2',
        'Document ID': 'users/fb/characterSheets/x',
        _key: 'old',
        email: 'legacy@example.test',
      },
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.kind).toBe('character');
    expect(parsed.characters[0].name).toBe('Ragnar Testborn');
    const character = parsed.characters[0] as Record<string, unknown>;
    expect(character.userId).toBeUndefined();
    expect(character.rev).toBeUndefined();
    for (const field of [
      'gameSystem',
      'advancedPath',
      'alternatePath',
      'migratedFrom',
      'migratedAt',
      'migratedFromUid',
      'originalFirebaseId',
      'Document ID',
      '_key',
      'email',
    ]) {
      expect(
        Object.prototype.hasOwnProperty.call(character, field),
        field,
      ).toBe(false);
    }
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

  it('принимает одиночный стол 5.1', () => {
    const table = makePortableTable();
    const parsed = parse({ metadata: meta('table'), table });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.kind).toBe('table');
    expect(parsed.tables).toEqual([table]);
    expect(parsed.characters).toEqual([]);
    expect(parsed.warnings).toEqual([]);
  });

  it('принимает 5.1 с главами/локациями и прокидывает warning с номером стола', () => {
    const table = makePortableTable({
      ...makeLayoutFields(),
      activeSceneIndex: 0,
    });
    const raw = JSON.parse(JSON.stringify(table));
    raw.ownerUid = 'user-x';
    const parsed = parse({
      metadata: meta('table', { version: '5.1' }),
      table: raw,
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.warnings).toEqual([
      { code: 'unknown_field', params: { field: 'ownerUid', table: 1 } },
    ]);
    expect(parsed.tables[0].chapters).toEqual(table.chapters);
    expect(parsed.tables[0].locations).toEqual(table.locations);
    expect(parsed.tables[0].scenes![0].chapterRef).toBe('chapter1');
  });

  it('принимает legacy 5.0: folder сцен превращается в главы', () => {
    const raw = {
      ...makePortableTable({
        chapters: undefined,
        locations: undefined,
        scenes: [
          scene('Мост', { folder: ' Акт I ' }),
          scene('Зал', { folder: 'Акт II' }),
          scene('Двор', { folder: 'Акт I' }),
          scene('Поле'),
        ],
        activeSceneIndex: 0,
      }),
    };
    const parsed = parse({
      metadata: meta('table', { version: '5.0' }),
      table: JSON.parse(JSON.stringify(raw)),
    });

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.tables[0].chapters).toEqual([
      { ref: 'chapter1', name: 'Акт I', order: 0 },
      { ref: 'chapter2', name: 'Акт II', order: 1 },
    ]);
    expect(parsed.tables[0].locations).toEqual([]);
    expect(parsed.tables[0].scenes!.map((item) => item.chapterRef)).toEqual([
      'chapter1',
      'chapter2',
      'chapter1',
      undefined,
    ]);
    expect(JSON.stringify(parsed.tables[0])).not.toContain('folder');
  });

  it('принимает бэкап 5.1 с листами и столами', () => {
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

  it('принимает бэкап 5.1 из одних столов', () => {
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

  it('отклоняет чужое приложение и будущий мажор формата', () => {
    const foreign = parse({
      metadata: { ...meta('character'), appName: 'OtherApp' },
      character: makeCharacter('dnd5e'),
    });
    expect(foreign.ok).toBe(false);
    if (foreign.ok) return;
    expect(foreign.reason).toBe('foreign_app');

    const newer = parse({
      metadata: { ...meta('character'), version: '6.0' },
      character: makeCharacter('dnd5e'),
    });
    expect(newer.ok).toBe(false);
    if (newer.ok) return;
    expect(newer.reason).toBe('unsupported_version');
    expect(newer.error).toMatch(/5\.x/);
    expect(newer.error).toMatch(/[Пп]ереэкспортируйте/);
  });

  it.each(['4.1', '4.0', '3.0', '2.1', '2.0'])(
    'отклоняет старую версию %s с просьбой переэкспортировать',
    (version) => {
      const parsed = parse({
        metadata: { ...meta('character'), version },
        character: makeCharacter(SYSTEM_ID),
      });
      expect(parsed.ok).toBe(false);
      if (parsed.ok) return;
      expect(parsed.reason).toBe('unsupported_version');
      expect(parsed.error).toMatch(/5\.x/);
      expect(parsed.error).toMatch(/[Пп]ереэкспортируйте/);
    },
  );

  it('отклоняет конверт 5.1 со старой версией схемы листа', () => {
    const parsed = parse({
      metadata: meta('character'),
      character: makeCharacter(SYSTEM_ID, { schemaVersion: 3 }),
    });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toBe('invalid_character');
    expect(parsed.error).toMatch(/версии схемы/);
    expect(parsed.error).toMatch(/[Пп]ереэкспортируйте/);
  });

  it('отклоняет старое имя приложения с просьбой переэкспортировать', () => {
    const legacy = parse({
      metadata: {
        ...meta('character'),
        appName: 'DigitalCharsheets-qwen',
      },
      character: makeCharacter(SYSTEM_ID),
    });
    expect(legacy.ok).toBe(false);
    if (legacy.ok) return;
    expect(legacy.reason).toBe('legacy_app');
    expect(legacy.error).toMatch(/[Пп]ереэкспортируйте/);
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
      character: { systemId: generatedPluginManifests[0].id, name: '  ' },
    });
    expect(nameless.ok).toBe(false);
    if (nameless.ok) return;
    expect(nameless.error).toMatch(/имя/i);
  });
});
