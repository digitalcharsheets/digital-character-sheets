import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getEmailIndexFile } from '@/lib/data-dir';
import { newUid } from '@/lib/ids';
import {
  claimEmailInIndex,
  lookupEmailOwner,
  rebuildEmailIndex,
  releaseEmailInIndex,
} from '@/lib/mail/email-index';

import { readJson, removeDir, userPaths, useTempDataDir } from '@tests/support';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

function writeProfile(
  uid: string,
  email: string | undefined,
  options: { verified?: boolean; status?: string } = {},
) {
  const paths = userPaths(dataDir, uid);
  fs.mkdirSync(paths.userDir, { recursive: true });
  fs.writeFileSync(
    paths.userFile,
    JSON.stringify({
      schemaVersion: 7,
      uid,
      username: 'hero',
      displayName: 'Hero',
      passwordHash: 'x',
      role: 'user',
      isBlocked: false,
      ...(email !== undefined ? { contactEmail: email } : {}),
      ...(options.verified
        ? { contactEmailVerifiedAt: '2026-12-01T00:00:00.000Z' }
        : {}),
      ...(options.status ? { contactEmailStatus: options.status } : {}),
    }),
  );
}

describe('email index', () => {
  it('индексирует только подтверждённые адреса и нормализует их', async () => {
    const verified = newUid();
    const unverified = newUid();
    writeProfile(verified, '  Hero@Example.com ', { verified: true });
    writeProfile(unverified, 'other@example.com');

    const { index, issues } = await rebuildEmailIndex();
    expect(issues).toEqual([]);
    expect(index.emails).toEqual({ 'hero@example.com': verified });

    const stored = readJson(getEmailIndexFile());
    expect(stored).toEqual({
      version: 1,
      emails: { 'hero@example.com': verified },
    });
  });

  it('не индексирует невалидный адрес и bounced не отменяет владение', async () => {
    const bounced = newUid();
    const broken = newUid();
    writeProfile(bounced, 'hero@example.com', {
      verified: true,
      status: 'bounced',
    });
    writeProfile(broken, 'not-an-email', { verified: true });

    const { index } = await rebuildEmailIndex();
    expect(index.emails['hero@example.com']).toBe(bounced);
    expect(Object.keys(index.emails)).toHaveLength(1);
  });

  it('конфликт двух подтверждений решается детерминированно и пишет uid без адреса', async () => {
    const a = '00000000-0000-4000-8000-000000000001';
    const b = '00000000-0000-4000-8000-000000000002';
    writeProfile(b, 'same@example.com', { verified: true });
    writeProfile(a, 'same@example.com', { verified: true });

    const { index, issues } = await rebuildEmailIndex();
    expect(index.emails['same@example.com']).toBe(a);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain(a);
    expect(issues[0]).toContain(b);
    expect(issues[0]).not.toContain('same@example.com');
  });

  it('lookup находит владельца по нормализованному адресу', async () => {
    const uid = newUid();
    writeProfile(uid, 'hero@example.com', { verified: true });
    await rebuildEmailIndex();

    expect(await lookupEmailOwner('  HERO@example.com ')).toBe(uid);
    expect(await lookupEmailOwner('other@example.com')).toBeNull();
    expect(await lookupEmailOwner('broken')).toBeNull();
  });

  it('claim/release меняют только свой адрес', () => {
    const a = newUid();
    const b = newUid();
    const index = {
      version: 1 as const,
      emails: {} as Record<string, string>,
    };

    expect(claimEmailInIndex(index, 'hero@example.com', a)).toEqual({
      ok: true,
    });
    expect(index.emails['hero@example.com']).toBe(a);

    const taken = claimEmailInIndex(index, 'HERO@example.com', b);
    expect(taken).toEqual({ ok: false, owner: a });

    expect(releaseEmailInIndex(index, 'hero@example.com', b)).toBe(false);
    expect(index.emails['hero@example.com']).toBe(a);
    expect(releaseEmailInIndex(index, 'hero@example.com', a)).toBe(true);
    expect(index.emails).toEqual({});
  });

  it('readEmailIndex пересобирает отсутствующий файл при lookup', async () => {
    const uid = newUid();
    writeProfile(uid, 'hero@example.com', { verified: true });

    expect(await lookupEmailOwner('hero@example.com')).toBe(uid);
    expect(fs.existsSync(getEmailIndexFile())).toBe(true);
    expect(path.basename(getEmailIndexFile())).toBe('emails.json');
  });
});
