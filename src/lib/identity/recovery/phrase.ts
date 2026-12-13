import { withDataLock } from '../../data-lock';
import { verifyPasswordAsync } from '../../security/password';
import {
  hashRecoveryPhraseAsync,
  normalizePhrase,
} from '../../security/phrase';
import { phrasePolicyError } from '../../security/phrase-policy';
import { writeStoredUser } from '../../user-schema';
import { getStoredUser } from '../account/profile';

/**
 * Recovery-фраза: установка и смена из живой сессии.
 *
 * На диск уходит только хэш: сама фраза доказывает владение аккаунтом.
 * Смена требует текущий пароль (или sudo), иначе украденная cookie стала бы
 * постоянным захватом аккаунта; установка для тестов и миграций — без него.
 */

/**
 * Сохранить recovery-фразу. На диск уходит только хэш: сама фраза — секрет,
 * доказывающий владение аккаунтом.
 */
export async function setRecoveryPhrase(
  uid: string,
  phrase: string,
): Promise<boolean> {
  if (normalizePhrase(phrase) === '') {
    console.error('Failed to set recovery phrase: empty phrase');
    return false;
  }
  try {
    return withDataLock(async () => {
      const stored = await getStoredUser(uid);
      if (!stored) {
        console.error('Failed to set recovery phrase: user not found');
        return false;
      }
      await writeStoredUser(uid, {
        ...stored,
        recoveryPhrase: await hashRecoveryPhraseAsync(phrase),
        updatedAt: new Date().toISOString(),
      });
      return true;
    });
  } catch (e) {
    console.error('Error setting recovery phrase:', e);
    return false;
  }
}

export type ChangeRecoveryPhraseReason =
  | 'invalid_password'
  | 'invalid_phrase'
  | 'invalid_input'
  | 'not_found'
  | 'failed';

export interface ChangeRecoveryPhraseResult {
  success: boolean;
  reason?: ChangeRecoveryPhraseReason;
  error?: string;
}

/**
 * Сменить фразу из живой сессии. В отличие от `setRecoveryPhrase` (внутренняя
 * запись для тестов и миграций), здесь обязателен текущий пароль: украденная
 * cookie не должна превращаться в постоянный захват аккаунта (SEC-21).
 * Пароль сверяется под локом с актуальным файлом, как в `updateUserProfile`.
 */
export async function changeRecoveryPhrase(
  uid: string,
  phrase: string,
  currentPassword: string | undefined,
  options: { reauthenticated?: boolean } = {},
): Promise<ChangeRecoveryPhraseResult> {
  if (
    !options.reauthenticated &&
    (!currentPassword || currentPassword === '')
  ) {
    return {
      success: false,
      reason: 'invalid_password',
      error: 'Current password is incorrect.',
    };
  }
  if (normalizePhrase(phrase) === '') {
    return {
      success: false,
      reason: 'invalid_input',
      error: 'Phrase is required.',
    };
  }
  const phraseError = phrasePolicyError(phrase);
  if (phraseError) {
    return {
      success: false,
      reason: 'invalid_phrase',
      error: phraseError,
    };
  }
  try {
    return await withDataLock(async (): Promise<ChangeRecoveryPhraseResult> => {
      const stored = await getStoredUser(uid);
      if (!stored) {
        return {
          success: false,
          reason: 'not_found',
          error: 'User not found.',
        };
      }
      if (!options.reauthenticated) {
        const check = await verifyPasswordAsync(
          stored.passwordHash,
          currentPassword,
        );
        if (!check.valid) {
          return {
            success: false,
            reason: 'invalid_password',
            error: 'Current password is incorrect.',
          };
        }
      }
      await writeStoredUser(uid, {
        ...stored,
        recoveryPhrase: await hashRecoveryPhraseAsync(phrase),
        updatedAt: new Date().toISOString(),
      });
      return { success: true };
    });
  } catch (e) {
    console.error('Error changing recovery phrase:', e);
    return {
      success: false,
      reason: 'failed',
      error: 'Failed to update recovery phrase.',
    };
  }
}
