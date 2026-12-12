/**
 * Формат dcs-export 4.0: имена файлов, конверты character/table/backup,
 * round-trip build → parse и чтение старого 3.0.
 */

import fs from 'node:fs';

import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';

import { generatedPlugins } from '@/games/registry.sync.generated';
import {
  buildBackupExport,
  buildCharacterExport,
  buildTableExport,
  DEFAULT_EXPORT_CONFIG,
  EXPORT_APP_NAME,
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  exportFileName,
  parseExportPayload,
} from '@/lib/export-utils';

import { makeCharacter } from '@tests/support';
import { makePortableTable } from '@tests/support/table-fixtures';

// xlsx 0.20 в Node подхватывает fs только при CJS-загрузке; под vitest (ESM)
// детект не срабатывает, и writeFile/readFile уходят в браузерную ветку.
// Явно сообщаем библиотеке про node:fs — это нужно только тестам.
XLSX.set_fs(fs);

describe('export format', () => {
  const date = new Date('2026-11-08T12:34:56.000Z');

  it('имена файлов: лист, стол и бэкап', () => {
    expect(exportFileName('character', { name: 'Ragnar Testborn', date })).toBe(
      'dcs_character_Ragnar_Testborn_2026-11-08.json',
    );
    expect(exportFileName('table', { name: 'Стол мастера', date })).toBe(
      'dcs_table_Стол_мастера_2026-11-08.json',
    );
    expect(exportFileName('backup', { login: 'petya', date })).toBe(
      'dcs_backup_petya_2026-11-08.json',
    );
    expect(
      exportFileName('character', {
        name: 'Ragnar Testborn',
        date,
        extension: 'xlsx',
      }),
    ).toBe('dcs_character_Ragnar_Testborn_2026-11-08.xlsx');
  });

  it('чистит недопустимые для ФС символы, кириллицу сохраняет', () => {
    expect(exportFileName('character', { name: 'A/B: C*?<>|', date })).toBe(
      'dcs_character_AB_C_2026-11-08.json',
    );
    expect(exportFileName('character', { name: 'Иван Грозный', date })).toBe(
      'dcs_character_Иван_Грозный_2026-11-08.json',
    );
  });

  it('buildCharacterExport: конверт 4.0 с metadata и без служебных полей', () => {
    const payload = buildCharacterExport(
      makeCharacter('dnd5e', { name: 'Ragnar Testborn' }) as any,
      DEFAULT_EXPORT_CONFIG,
      date,
    );

    expect(payload.metadata).toMatchObject({
      appName: EXPORT_APP_NAME,
      format: EXPORT_FORMAT,
      version: EXPORT_FORMAT_VERSION,
      kind: 'character',
      exportDate: date.toISOString(),
      characterCount: 1,
    });
    expect(payload.metadata.version).toBe('4.1');
    expect(payload.metadata.tableCount).toBeUndefined();
    expect(payload.metadata.config).toEqual(DEFAULT_EXPORT_CONFIG);
    expect((payload.character as any).userId).toBeUndefined();
    expect(payload.character.name).toBe('Ragnar Testborn');
  });

  it('buildTableExport: kind table, tableCount, без uid и invite hash', () => {
    const table = makePortableTable();
    const payload = buildTableExport(table, date);

    expect(payload.metadata).toMatchObject({
      kind: 'table',
      version: EXPORT_FORMAT_VERSION,
      characterCount: 0,
      tableCount: 1,
      exportDate: date.toISOString(),
    });
    expect(payload.table).toEqual(table);

    const json = JSON.stringify(payload);
    // В файле только личные данные владельца: ни аккаунта, ни участников,
    // ни инвайта, ни служебных версий.
    expect(json).not.toContain('userId');
    expect(json).not.toContain('ownerUid');
    expect(json).not.toContain('archivedBy');
    expect(json).not.toMatch(/"m_[0-9A-Z]{10}"/);

    const parsed = parseExportPayload(JSON.parse(json), date);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.kind).toBe('table');
    expect(parsed.tables).toEqual([table]);
    expect(parsed.characters).toEqual([]);
    expect(parsed.metadata.tableCount).toBe(1);
    expect(parsed.warnings).toEqual([]);
  });

  it('buildBackupExport: листы и столы в одном конверте', () => {
    const payload = buildBackupExport(
      [
        makeCharacter('dnd5e', { id: 'a', rev: 3 }),
        makeCharacter('dh1', { id: 'b', rev: 8 }),
      ] as any,
      { account: 'petya', tables: [makePortableTable()], now: date },
    );

    expect(payload.metadata).toMatchObject({
      kind: 'backup',
      version: EXPORT_FORMAT_VERSION,
      characterCount: 2,
      tableCount: 1,
      account: 'petya',
      exportDate: date.toISOString(),
    });
    expect(payload.characters).toHaveLength(2);
    expect(payload.tables).toHaveLength(1);
    expect((payload.characters[0] as any).userId).toBeUndefined();
    // `rev` относится к файлу на сервере: в переносимый JSON он не попадает.
    expect((payload.characters[0] as any).rev).toBeUndefined();
    expect((payload.characters[1] as any).rev).toBeUndefined();
  });

  it('бэкап из одних столов валиден: листов может не быть', () => {
    const payload = buildBackupExport([], {
      tables: [makePortableTable()],
      now: date,
    });
    expect(payload.metadata.characterCount).toBe(0);
    expect(payload.metadata.tableCount).toBe(1);

    const parsed = parseExportPayload(
      JSON.parse(JSON.stringify(payload)),
      date,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.characters).toEqual([]);
    expect(parsed.tables).toHaveLength(1);
  });

  it('3.0 читается нативно: конверт, листы, без tables', () => {
    // Файл прошлой версии: имя приложения могло быть старым, столов в
    // формате 3.0 нет.
    const legacy = {
      metadata: {
        appName: 'DigitalCharsheets-qwen',
        format: EXPORT_FORMAT,
        version: '3.0',
        kind: 'backup',
        exportDate: date.toISOString(),
        characterCount: 1,
        account: 'petya',
      },
      characters: [makeCharacter(generatedPlugins[0].manifest.id, { id: 'a' })],
    };

    const parsed = parseExportPayload(legacy, date);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.kind).toBe('backup');
    expect(parsed.metadata.version).toBe('3.0');
    expect(parsed.characters).toHaveLength(1);
    expect(parsed.tables).toEqual([]);
    expect(parsed.warnings).toEqual([]);
  });

  it('в 3.0 не бывает kind table: отказ, а не пустой файл', () => {
    const parsed = parseExportPayload(
      {
        metadata: {
          appName: EXPORT_APP_NAME,
          format: EXPORT_FORMAT,
          version: '3.0',
          kind: 'table',
          exportDate: date.toISOString(),
          characterCount: 0,
        },
        table: makePortableTable(),
      },
      date,
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toBe('unsupported_version');
  });

  it('3.0 бэкап без characters отклоняется как пустой', () => {
    const parsed = parseExportPayload(
      {
        metadata: {
          appName: EXPORT_APP_NAME,
          format: EXPORT_FORMAT,
          version: '3.0',
          kind: 'backup',
          exportDate: date.toISOString(),
          characterCount: 0,
        },
        characters: [],
      },
      date,
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toBe('empty');
  });

  it('build отказывается экспортировать лист без имени', () => {
    expect(() =>
      buildCharacterExport(
        makeCharacter('dnd5e', { name: '' }) as any,
        DEFAULT_EXPORT_CONFIG,
      ),
    ).toThrow(/Экспорт отменён/);
  });

  it('экспортирует лист удалённого плагина как есть', () => {
    // Плагин не установлен: JSON-экспорт должен работать, а не падать.
    const payload = buildCharacterExport(
      { systemId: 'gone', gameSystem: 'Unknown', name: 'X', notes: 'n' } as any,
      DEFAULT_EXPORT_CONFIG,
    );
    expect((payload.character as any).name).toBe('X');
    expect((payload.character as any).systemId).toBe('gone');

    // Импорт такого файла по-прежнему требует установленный плагин.
    const parsed = parseExportPayload(
      JSON.parse(JSON.stringify(payload)),
      date,
    );
    expect(parsed.ok).toBe(false);
  });

  it('бэкап со старым именем приложения импортируется', () => {
    // Имя приложения менялось, и бэкапы прошлых версий не должны из-за этого
    // перестать открываться: appName не входит в версию формата.
    // Редакция не важна: проверяется только конверт, поэтому берём первый
    // зарегистрированный плагин вместо литерала игры.
    const payload = buildBackupExport(
      [makeCharacter(generatedPlugins[0].manifest.id, { id: 'a' })],
      { account: 'petya', now: date },
    );
    const legacy = JSON.parse(JSON.stringify(payload));
    legacy.metadata.appName = 'DigitalCharsheets-qwen';

    const parsed = parseExportPayload(legacy, date);
    expect(parsed.ok).toBe(true);
  });

  it('файл чужого приложения отклоняется', () => {
    const payload = buildBackupExport(
      [makeCharacter(generatedPlugins[0].manifest.id, { id: 'a' })],
      { account: 'petya', now: date },
    );
    const foreign = JSON.parse(JSON.stringify(payload));
    foreign.metadata.appName = 'SomeOtherApp';

    const parsed = parseExportPayload(foreign, date);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toBe('foreign_app');
  });

  it('round-trip: build → parse возвращает тот же набор', () => {
    const payload = buildBackupExport(
      [makeCharacter('dnd5e', { id: 'a' })] as any,
      { account: 'petya', now: date },
    );
    const parsed = parseExportPayload(
      JSON.parse(JSON.stringify(payload)),
      date,
    );

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.kind).toBe('backup');
    expect(parsed.characters).toHaveLength(1);
    expect(parsed.tables).toEqual([]);
    expect(parsed.metadata.account).toBe('petya');
    expect(parsed.warnings).toEqual([]);
  });

  it('предупреждает о расхождении tableCount', () => {
    const payload = buildBackupExport([], {
      tables: [makePortableTable()],
      now: date,
    });
    const tampered = JSON.parse(JSON.stringify(payload));
    tampered.metadata.tableCount = 9;

    const parsed = parseExportPayload(tampered, date);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.warnings).toEqual([
      { code: 'table_count_mismatch', params: { declared: 9, actual: 1 } },
    ]);
  });
});
