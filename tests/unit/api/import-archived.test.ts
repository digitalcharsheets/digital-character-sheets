import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  archiveCharacterFromServer,
  getCharactersFromServer,
  saveCharacterToServer,
} from '@/lib/characters';
import { buildBackupExport } from '@/lib/export-utils';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import { registerAs } from '@tests/support/api-auth';
import {
  exportAs,
  IMPORT_TEST_DATE,
  importAs,
} from '@tests/support/export-import-api';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';

/** Архивные листы: право на доступ и Backup All отдают их, импорт — активными. */

const date = IMPORT_TEST_DATE;

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('архивные листы в бэкапе', () => {
  it('?archived=1 попадает в бэкап и восстанавливается активным с warning', async () => {
    const owner = await registerAs('imp-archived');
    await saveCharacterToServer(
      owner.uid,
      makeCharacter(PARTY_TEST_SYSTEM, {
        id: 'char-arch',
        name: 'Архивный',
        userId: owner.uid,
      }),
    );
    await archiveCharacterFromServer(owner.uid, 'char-arch');

    const archived = await exportAs(owner.cookie, '?archived=1');
    expect(archived).toHaveLength(1);
    const payload = buildBackupExport([], {
      archivedCharacters: archived as never,
      now: date,
    });
    expect(payload.metadata.version).toBe('5.10');
    expect(payload.metadata.archivedCharacterCount).toBe(1);
    expect(payload.archivedCharacters).toHaveLength(1);

    const second = await registerAs('imp-archived-second');
    const body = await (await importAs(second.cookie, payload)).json();
    expect(body.characters).toHaveLength(1);
    expect(body.warnings).toContainEqual({
      code: 'archived_restored',
      params: { name: 'Архивный' },
    });
    const active = await getCharactersFromServer(second.uid);
    expect(active.map((character) => character.name)).toContain('Архивный');
  });
});
