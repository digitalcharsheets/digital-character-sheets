import { expect } from 'vitest';

import { authenticateUser, setRecoveryPhrase } from '@/lib/identity';

import { readJson, userPaths } from '@tests/support';

/** Создать аккаунт и задать ему recovery-фразу (общий шаг recovery-тестов). */
export async function setupRecoveryAccount(
  dataDir: string,
  username = 'recoverer',
  password = 'pass-one-1234',
  phrase = 'alpha beta gamma',
): Promise<string> {
  const result = await authenticateUser(username, password);
  const uid = result.user!.uid;
  expect(await setRecoveryPhrase(uid, phrase)).toBe(true);
  return uid;
}

/** Сохранённая recovery-фраза профиля (хэш или открытый текст при миграции). */
export function storedRecoveryPhrase(dataDir: string, uid: string) {
  return readJson(userPaths(dataDir, uid).userFile).recoveryPhrase;
}
