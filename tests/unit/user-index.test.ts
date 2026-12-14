import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import {
  rebuildLoginIndex,
  resetLoginIndexRebuildCooldown,
  resolveLogin,
} from '@/lib/user-index';
import { USER_SCHEMA_VERSION } from '@/lib/user-schema';

import {
  loginIndexPath,
  readJson,
  removeDir,
  useTempDataDir,
  writeUserProfile,
} from '@tests/support';
import { sha256 } from '@tests/support/hash';

/**
 * Индекс логинов: ключ — только `username`. Legacy-поле `email` алиасом не
 * считается и в индекс не попадает, даже если другого логина у профиля нет.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetLoginIndexRebuildCooldown();
});

afterEach(() => {
  removeDir(dataDir);
});

const CREATED_AT = '2025-01-01T00:00:00.000Z';

function profile(
  uid: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: USER_SCHEMA_VERSION,
    uid,
    displayName: 'Hero',
    passwordHash: sha256('pass-one-1234'),
    role: 'user',
    isBlocked: false,
    emailOtpEnabled: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...extra,
  };
}

describe('индекс логинов', () => {
  it('строит индекс только по username и игнорирует legacy email', async () => {
    const heroUid = newUid();
    writeUserProfile(
      dataDir,
      heroUid,
      profile(heroUid, { username: 'Hero', email: 'hero@example.com' }),
    );
    const legacyUid = newUid();
    writeUserProfile(
      dataDir,
      legacyUid,
      profile(legacyUid, { email: 'legacy@example.com' }),
    );

    const index = await rebuildLoginIndex();
    expect(index.logins).toEqual({ hero: heroUid });
    expect(readJson(loginIndexPath(dataDir)).logins).toEqual({
      hero: heroUid,
    });
  });

  it('resolveLogin не находит аккаунт по legacy email', async () => {
    const heroUid = newUid();
    writeUserProfile(
      dataDir,
      heroUid,
      profile(heroUid, { username: 'hero', email: 'other@example.com' }),
    );
    const legacyUid = newUid();
    writeUserProfile(
      dataDir,
      legacyUid,
      profile(legacyUid, { email: 'legacy@example.com' }),
    );

    expect(await resolveLogin('hero')).toBe(heroUid);
    expect(await resolveLogin('other@example.com')).toBeNull();
    expect(await resolveLogin('legacy@example.com')).toBeNull();
  });

  it('не пересобирает индекс по legacy email при промахе', async () => {
    const legacyUid = newUid();
    writeUserProfile(
      dataDir,
      legacyUid,
      profile(legacyUid, { email: 'legacy@example.com' }),
    );

    expect(await resolveLogin('legacy@example.com')).toBeNull();
    expect(readJson(loginIndexPath(dataDir)).logins).toEqual({});
  });
});
