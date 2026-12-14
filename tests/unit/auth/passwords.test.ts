/**
 * Пароли: миграция legacy sha256 → scrypt и политика длины (SEC-7).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  authenticateUser,
  registerUser,
  resetCredentialsWithToken,
  updateUserProfile,
} from '@/lib/identity';
import { newUid } from '@/lib/ids';
import { verifyPassword } from '@/lib/security/password';
import { isScryptHash } from '@/lib/security/scrypt';
import { issueRecoveryToken } from '@/lib/security/tokens';
import { resetLoginIndexRebuildCooldown, resolveLogin } from '@/lib/user-index';
import { USER_SCHEMA_VERSION } from '@/lib/user-schema';

import {
  readJson,
  removeDir,
  userPaths,
  useTempDataDir,
  writeUserProfile,
} from '@tests/support';
import { sha256 } from '@tests/support/hash';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

const CREATED_AT = '2025-01-01T00:00:00.000Z';

/** Профиль текущей версии с sha256-хэшем: такие пары перехэшируются при входе. */
function writeSha256Profile(uid: string, username: string, password: string) {
  return writeUserProfile(dataDir, uid, {
    schemaVersion: USER_SCHEMA_VERSION,
    uid,
    username,
    displayName: 'Legacy',
    passwordHash: sha256(password),
    role: 'user',
    isBlocked: false,
    emailOtpEnabled: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  });
}

describe('пароли: миграция хэшей и политика (SEC-7)', () => {
  it('старый sha256-аккаунт входит и получает scrypt-хэш', async () => {
    const uid = newUid();
    const paths = writeSha256Profile(uid, 'legacy-hash', 'legacy-pass-1234');

    const result = await authenticateUser('legacy-hash', 'legacy-pass-1234');
    expect(result.success).toBe(true);
    expect(result.user?.uid).toBe(uid);

    // Хэш на диске переписан прозрачно для пользователя.
    const stored = readJson(paths.userFile);
    expect(isScryptHash(stored.passwordHash)).toBe(true);
    expect(stored.passwordHash).not.toBe(sha256('legacy-pass-1234'));
    expect(verifyPassword(stored.passwordHash, 'legacy-pass-1234').valid).toBe(
      true,
    );
    // Перехэширование не меняет версию и остальные поля профиля.
    expect(stored.schemaVersion).toBe(USER_SCHEMA_VERSION);
    expect(stored.role).toBe('user');
    expect(stored.isBlocked).toBe(false);

    // Повторный вход работает уже по новому хэшу.
    expect(
      (await authenticateUser('legacy-hash', 'legacy-pass-1234')).success,
    ).toBe(true);
    expect(
      (await authenticateUser('legacy-hash', 'wrong-pass-1234')).success,
    ).toBe(false);
  });

  it('неверный пароль не переписывает устаревший хэш', async () => {
    const uid = newUid();
    const legacyHash = sha256('legacy-pass-1234');
    const paths = writeUserProfile(dataDir, uid, {
      schemaVersion: USER_SCHEMA_VERSION,
      uid,
      username: 'legacy-stays',
      displayName: 'Legacy',
      passwordHash: legacyHash,
      role: 'user',
      isBlocked: false,
      emailOtpEnabled: false,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    });

    expect(
      (await authenticateUser('legacy-stays', 'other-pass-1234')).success,
    ).toBe(false);
    expect(readJson(paths.userFile).passwordHash).toBe(legacyHash);
  });

  it('registerUser и updateUserProfile требуют минимум 12 символов', async () => {
    const tooShort = await registerUser(
      'short-pw',
      'short123',
      'Short',
      'amber cobalt',
    );
    expect(tooShort.success).toBe(false);
    expect(tooShort.reason).toBe('invalid_input');
    expect(tooShort.error).toContain('at least 12');

    const created = await authenticateUser('policy-user', 'valid-pass-1234');
    const uid = created.user!.uid;
    const before = readJson(userPaths(dataDir, uid).userFile).passwordHash;

    const update = await updateUserProfile(
      uid,
      'policy-user',
      'Policy',
      'short123',
    );
    expect(update.success).toBe(false);
    expect(update.error).toContain('at least 12');
    // Неудачная валидация не трогает профиль.
    expect(readJson(userPaths(dataDir, uid).userFile).passwordHash).toBe(
      before,
    );

    // Пустая строка — это «не менять пароль», а не «установить пустой».
    expect(
      (await updateUserProfile(uid, 'policy-user', 'Policy', '   ')).success,
    ).toBe(true);
  });

  it('resetCredentialsWithToken требует минимум 12 символов', async () => {
    const uid = (await authenticateUser('reset-policy', 'valid-pass-1234'))
      .user!.uid;
    const { token } = await issueRecoveryToken(uid);

    const tooShort = await resetCredentialsWithToken(token, 'short123');
    expect(tooShort.success).toBe(false);
    expect(tooShort.reason).toBe('invalid_input');
    // Пароль не сменился, а токен не сгорел на валидации.
    expect(
      (await authenticateUser('reset-policy', 'valid-pass-1234')).success,
    ).toBe(true);
    expect(
      (await resetCredentialsWithToken(token, 'fresh-valid-1234')).success,
    ).toBe(true);
  });

  it('resolveLogin пересобирает индекс не чаще раза в минуту', async () => {
    await authenticateUser('index-known', 'valid-pass-1234');
    resetLoginIndexRebuildCooldown();

    // Первый промах — пересборка разрешена (индекс перечитывается с диска).
    expect(await resolveLogin('ghost-one')).toBeNull();

    // Новый профиль, о котором индекс ещё не знает.
    const lateUid = newUid();
    writeSha256Profile(lateUid, 'late-user', 'valid-pass-1234');

    // В пределах cooldown пересборки нет, поэтому промах остаётся промахом.
    expect(await resolveLogin('late-user')).toBeNull();

    // После сброса троттлинга тот же логин находится: значит, дело было
    // именно в пропущенном скане, а не в отсутствии данных.
    resetLoginIndexRebuildCooldown();
    expect(await resolveLogin('late-user')).toBe(lateUid);
  });
});
