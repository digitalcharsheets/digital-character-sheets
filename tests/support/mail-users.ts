import fs from 'node:fs';
import path from 'node:path';

import { getEmailIndexFile } from '@/lib/data-dir';
import { getStoredUser } from '@/lib/server-auth';
import { writeStoredUser, type StoredUser } from '@/lib/user-schema';

import { loginAs } from './api-auth';

/**
 * Аккаунт с подтверждённым почтовым адресом: регистрация email-логином,
 * verified-флаг, запись в индексе. `totp` добавляет фиктивный включённый
 * второй фактор, чтобы проверить его снятие при сбросе.
 */
export async function createVerifiedMailUser(
  username = 'hero@example.com',
  options: { totp?: boolean; role?: 'user' | 'admin' } = {},
): Promise<{ uid: string; user: StoredUser }> {
  const { uid } = await loginAs(username);
  const user = await getStoredUser(uid);
  const now = new Date().toISOString();
  await writeStoredUser(uid, {
    ...user!,
    contactEmail: username,
    contactEmailVerifiedAt: now,
    contactEmailStatus: 'ok',
    contactEmailSource: 'login-registration',
    ...(options.role ? { role: options.role } : {}),
    ...(options.totp
      ? {
          totp: { secret: 'v1.fake.iv.tag', enabledAt: now },
          totpBackupCodes: ['hash-1'],
        }
      : {}),
  });
  fs.mkdirSync(path.dirname(getEmailIndexFile()), { recursive: true });
  fs.writeFileSync(
    getEmailIndexFile(),
    JSON.stringify({ version: 1, emails: { [username]: uid } }),
  );
  return { uid, user: (await getStoredUser(uid))! };
}
