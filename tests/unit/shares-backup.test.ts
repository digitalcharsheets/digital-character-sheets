import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  getShareForCharacter,
  hashShareToken,
  issueShareToken,
  revokeShareForCharacter,
  saveCharacterToServer,
  updateShareForCharacter,
} from '@/lib/characters';
import { newUid } from '@/lib/ids';
import { getSharesFile } from '@/lib/storage';

import {
  createUserFolder,
  makeCharacter,
  pluginIds,
  readJson,
  removeDir,
  useTempDataDir,
} from '@tests/support';

/**
 * `shares.json` пишется с `{ backup: true }`: первая запись `.bak` не создаёт,
 * каждая следующая оставляет ровно одну копию предыдущего реестра. В `.bak`
 * только SHA-256-хэши, не bearer-токены; приложение его не читает, поэтому
 * отозванная ссылка из `.bak` в рантайме не «воскресает».
 */

const CHARACTER_ID = 'char-1';
const NOW = Date.parse('2026-05-12T18:00:00.000Z');
const SYSTEM = pluginIds()[0];

let dataDir: string;
let uid: string;

interface SharesFileShape {
  version: number;
  shares: Record<string, Record<string, unknown>>;
}

function sharesPath(): string {
  return getSharesFile();
}

function backupPath(): string {
  return `${getSharesFile()}.bak`;
}

function readSharesFile(file = sharesPath()): SharesFileShape {
  return readJson<SharesFileShape>(file);
}

function backupFiles(): string[] {
  return fs.readdirSync(dataDir).filter((name) => name.endsWith('.bak'));
}

beforeEach(async () => {
  dataDir = useTempDataDir();
  uid = newUid();
  await createUserFolder(uid, 'share-backup-user', 'Share Backup');
  await saveCharacterToServer(uid, makeCharacter(SYSTEM, { id: CHARACTER_ID }));
});

afterEach(() => {
  removeDir(dataDir);
});

describe('shares.json: один .bak', () => {
  it('первый выпуск — без .bak; перевыпуск — .bak с предыдущим реестром', async () => {
    const first = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    expect(fs.existsSync(backupPath())).toBe(false);
    expect(readSharesFile().version).toBe(1);

    const firstHash = hashShareToken(first.token);
    expect(Object.keys(readSharesFile().shares)).toEqual([firstHash]);

    // Перевыпуск заменяет запись листа: перед подменой пишется .bak.
    const second = await issueShareToken(uid, CHARACTER_ID, {
      nowMs: NOW + 1000,
    });
    const secondHash = hashShareToken(second.token);

    expect(backupFiles()).toEqual(['shares.json.bak']);
    const backup = readSharesFile(backupPath());
    expect(backup.version).toBe(1);
    expect(Object.keys(backup.shares)).toEqual([firstHash]);
    expect(readSharesFile().shares[firstHash]).toBeUndefined();
    expect(readSharesFile().shares[secondHash]).toBeTruthy();

    // В .bak только хэши: ни одного bearer-токена в нём нет.
    const backupRaw = fs.readFileSync(backupPath(), 'utf8');
    expect(backupRaw).not.toContain(first.token);
    expect(backupRaw).not.toContain(second.token);
    expect(Object.keys(backup.shares)[0]).toMatch(/^[0-9a-f]{64}$/);
  });

  it('update и revoke заменяют .bak предыдущей версией, копия остаётся одна', async () => {
    const { token } = await issueShareToken(uid, CHARACTER_ID, { nowMs: NOW });
    const hash = hashShareToken(token);

    await updateShareForCharacter(uid, CHARACTER_ID, {
      includeHistory: true,
      nowMs: NOW + 1000,
    });

    expect(backupFiles()).toEqual(['shares.json.bak']);
    expect(readSharesFile(backupPath()).shares[hash].includeHistory).toBe(
      false,
    );
    expect(readSharesFile().shares[hash].includeHistory).toBe(true);

    await revokeShareForCharacter(uid, CHARACTER_ID);

    // Одна копия: вторая запись заменила .bak предыдущим (уже с includeHistory).
    expect(backupFiles()).toEqual(['shares.json.bak']);
    const backup = readSharesFile(backupPath());
    expect(backup.shares[hash].includeHistory).toBe(true);
    expect(readSharesFile()).toMatchObject({ version: 1, shares: {} });
    expect(fs.existsSync(backupPath())).toBe(true);

    // Приложение .bak не читает: отозванная ссылка не работает.
    expect(
      await getShareForCharacter(uid, CHARACTER_ID, { nowMs: NOW + 2000 }),
    ).toBeNull();
  });
});
