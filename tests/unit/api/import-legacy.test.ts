/**
 * POST /api/import: отказ старым версиям формата и старому имени приложения,
 * вычистка legacy-полей листа при импорте 5.x. Успешный round-trip и каталог
 * редакций — в `import.test.ts`, архивные листы — в `import-archived.test.ts`.
 */

import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetWriteSeqGuard } from '@/lib/characters';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import {
  makeCharacter,
  readJson,
  removeDir,
  userPaths,
  useTempDataDir,
} from '@tests/support';
import { registerAs } from '@tests/support/api-auth';
import { IMPORT_TEST_DATE, importAs } from '@tests/support/export-import-api';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';

const date = IMPORT_TEST_DATE;

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetWriteSeqGuard();
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
  resetWriteSeqGuard();
});

const LEGACY_FIELDS = [
  'gameSystem',
  'advancedPath',
  'alternatePath',
  'migratedFrom',
  'migratedFromUid',
  'originalFirebaseId',
  'Document ID',
  '_key',
  'email',
] as const;

function envelope(
  overrides: {
    version?: string;
    appName?: string;
    character?: Record<string, unknown>;
  } = {},
) {
  return {
    metadata: {
      appName: overrides.appName ?? 'Digital Character Sheets',
      format: 'dcs-export',
      version: overrides.version ?? '5.0',
      kind: 'character',
      exportDate: date.toISOString(),
      characterCount: 1,
    },
    character:
      overrides.character ??
      makeCharacter(PARTY_TEST_SYSTEM, { name: 'Лист импорта' }),
  };
}

describe('POST /api/import: отказ старого формата и legacy-полей', () => {
  it('старые конверты 2.0–4.1 отклоняются с просьбой переэкспортировать', async () => {
    const second = await registerAs('imp-legacy');
    for (const version of ['4.1', '4.0', '3.0', '2.1', '2.0']) {
      const res = await importAs(second.cookie, envelope({ version }));
      expect(res.status, version).toBe(400);
      const body = await res.json();
      expect(body.reason, version).toBe('unsupported_version');
      expect(body.error, version).toMatch(/[Пп]ереэкспортируйте/);
    }
  });

  it('старое имя приложения отклоняется с просьбой переэкспортировать', async () => {
    const second = await registerAs('imp-legacy-app');
    const res = await importAs(
      second.cookie,
      envelope({ appName: 'DigitalCharsheets-qwen' }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.reason).toBe('legacy_app');
    expect(body.error).toMatch(/[Пп]ереэкспортируйте/);
  });

  it('чужая версия и чужое приложение получают свои reason-коды', async () => {
    const second = await registerAs('imp-legacy-other');
    const newer = await importAs(second.cookie, envelope({ version: '6.0' }));
    expect(newer.status).toBe(400);
    expect((await newer.json()).reason).toBe('unsupported_version');

    const foreign = await importAs(
      second.cookie,
      envelope({ appName: 'SomeOtherApp' }),
    );
    expect(foreign.status).toBe(400);
    expect((await foreign.json()).reason).toBe('foreign_app');
  });

  it('импорт 5.x вычищает legacy-поля листа до записи на диск', async () => {
    const second = await registerAs('imp-legacy-fields');
    const res = await importAs(
      second.cookie,
      envelope({
        character: {
          ...makeCharacter(PARTY_TEST_SYSTEM, { name: 'Чистый лист' }),
          gameSystem: 'Old System',
          advancedPath: 'A',
          alternatePath: 'B',
          migratedFrom: 'firestore',
          migratedFromUid: 'fb-user',
          originalFirebaseId: 'fb-1',
          'Document ID': 'doc',
          _key: 'old',
          email: 'legacy@example.test',
        },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.characters).toHaveLength(1);

    const file = path.join(
      userPaths(dataDir, second.uid).charactersDir,
      `${body.characters[0].id}.json`,
    );
    const onDisk = readJson(file);
    expect(onDisk.name).toBe('Чистый лист');
    for (const field of LEGACY_FIELDS) {
      expect(onDisk[field], field).toBeUndefined();
    }
  });
});
