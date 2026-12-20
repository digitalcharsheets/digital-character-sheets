import { logFailure } from '@/lib/log';
import { withDataLock } from '@/lib/storage';

import {
  decryptTotpSecret,
  findBackupCodeIndex,
  getTotpKey,
  verifyTotpCode,
} from '../../security/totp';
import {
  readStoredUser,
  writeStoredUser,
  type StoredUser,
} from '../../user-schema';
import type { AuthResult } from '../internal';

/**
 * TOTP как второй фактор входа: проверка кода или backup-кода и запись
 * anti-replay состояния.
 *
 * Это общая часть одношагового входа (код пришёл вместе с паролем) и второй
 * ступени, поэтому она не может жить внутри одного из них.
 */

export type TotpLoginOutcome =
  { success: true; user: StoredUser } | { success: false; failure: AuthResult };

/**
 * Проверить TOTP-код (или backup-код) и сжечь его: последний принятый шаг
 * защищает от повторного использования, backup-код гасится навсегда.
 * Общая часть одношагового входа и второй ступени двухшагового.
 */
export async function verifyTotpForLogin(
  stored: StoredUser,
  code: string,
  locked?: boolean,
): Promise<TotpLoginOutcome> {
  const key = getTotpKey();
  const failure = (
    reason: 'totp_invalid' | 'totp_unavailable',
    error: string,
  ) =>
    ({
      success: false as const,
      failure: { success: false, error, reason } satisfies AuthResult,
    }) as const;
  if (!key) {
    return failure(
      'totp_unavailable',
      'Two-factor authentication is temporarily unavailable.',
    );
  }
  const secret = stored.totp
    ? decryptTotpSecret(stored.totp.secret, key, stored.uid)
    : null;
  if (!secret) {
    return failure(
      'totp_unavailable',
      'Two-factor authentication is temporarily unavailable.',
    );
  }
  const step = verifyTotpCode(secret, code, Date.now());
  if (step !== null) {
    if (stored.totp?.lastStep !== undefined && step <= stored.totp.lastStep) {
      return failure(
        'totp_invalid',
        'Two-factor authentication code has already been used.',
      );
    }
    return {
      success: true,
      user: await updateTotpState(stored, { lastStep: step }, locked),
    };
  }
  const backupIndex = findBackupCodeIndex(
    code,
    stored.totpBackupCodes ?? [],
    key,
    stored.uid,
  );
  if (backupIndex === -1) {
    return failure('totp_invalid', 'Invalid two-factor authentication code.');
  }
  return {
    success: true,
    user: await updateTotpState(
      stored,
      { usedBackupIndex: backupIndex },
      locked,
    ),
  };
}

/**
 * Обновить TOTP-состояние после входа: последний шаг (anti-replay) или
 * израсходованный backup-код. `locked` — вызывающий уже держит глобальный лок.
 */
async function updateTotpState(
  stored: StoredUser,
  update: { lastStep?: number; usedBackupIndex?: number },
  locked?: boolean,
): Promise<StoredUser> {
  const write = async (): Promise<StoredUser> => {
    const fresh = (await readStoredUser(stored.uid)) ?? stored;
    const currentTotp = fresh.totp;
    if (!currentTotp?.enabledAt) return fresh;
    const updated: StoredUser = {
      ...fresh,
      totp: { ...currentTotp },
      updatedAt: new Date().toISOString(),
    };
    if (update.lastStep !== undefined) {
      updated.totp = { ...currentTotp, lastStep: update.lastStep };
    }
    if (update.usedBackupIndex !== undefined) {
      updated.totpBackupCodes = (fresh.totpBackupCodes ?? []).filter(
        (_code, index) => index !== update.usedBackupIndex,
      );
    }
    await writeStoredUser(stored.uid, updated);
    return updated;
  };
  try {
    return locked ? await write() : await withDataLock(write);
  } catch (e) {
    // Вход не должен падать из-за best-effort обновления anti-replay:
    // код уже проверен, но повтор в окне возможен — это лучше 500.
    logFailure('auth.totp.update_state.failed', e, { uid: stored.uid });
    return stored;
  }
}
