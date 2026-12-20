import { logFailure } from '@/lib/log';
import { withDataLock } from '@/lib/storage';

import type { LocalUser } from '../../local-storage';
import {
  hashRecoveryPhraseAsync,
  isRecoveryPhraseHash,
  recoveryPhraseMatchesAsync,
} from '../../security/phrase';
import { isCurrentScryptParams } from '../../security/scrypt';
import { resolveLogin } from '../../user-index';
import { writeStoredUser } from '../../user-schema';
import { getStoredUser } from '../account/profile';
import { toLocalUser } from '../sessions/snapshot';

/**
 * ─── LANDMARK: RECOVERY VERIFY ──────────────────────────────────────────────
 * Проверка recovery-фразы: фраза сравнивается целиком (состав и порядок слов),
 * а не «хотя бы одно слово». Слова из листов персонажей фактором больше не
 * являются: их знает любой, кто видел лист, а автор персонажа не обязательно
 * владелец аккаунта.
 *
 * При успехе выдаётся НЕ сессия, а одноразовый токен (`security/tokens.ts`):
 * пароль и фразу меняет только `recover/update`, и только по токену.
 *
 * Старый формат (фраза открытым текстом) принимается один раз: сразу после
 * успешного совпадения значение перезаписывается хэшем.
 */
export type RecoveryFailureReason =
  'no_account' | 'no_phrase' | 'mismatch' | 'blocked';

export interface VerifyRecoveryResult {
  success: boolean;
  user?: LocalUser;
  reason?: RecoveryFailureReason;
  error?: string;
}

export async function verifyRecovery(
  username: string,
  recoveryPhraseInput: string,
): Promise<VerifyRecoveryResult> {
  const uid = await resolveLogin(username);
  if (!uid) {
    return {
      success: false,
      reason: 'no_account',
      error: 'No account found with this username/email.',
    };
  }
  const storedUser = await getStoredUser(uid);
  if (!storedUser) {
    return {
      success: false,
      reason: 'no_account',
      error: 'No account found with this username/email.',
    };
  }

  // Блокировка — это отказ администратора, а не проверка фразы. Ответ
  // остаётся единым (`recovery_failed`), чтобы не выдавать статус аккаунта.
  if (storedUser.isBlocked) {
    return {
      success: false,
      reason: 'blocked',
      error: 'Recovery verification failed.',
    };
  }

  if (!storedUser.recoveryPhrase) {
    return {
      success: false,
      reason: 'no_phrase',
      error: 'No recovery phrase set for this account.',
    };
  }

  if (
    !(await recoveryPhraseMatchesAsync(
      storedUser.recoveryPhrase,
      recoveryPhraseInput,
    ))
  ) {
    return {
      success: false,
      reason: 'mismatch',
      error: 'Recovery phrase does not match.',
    };
  }

  // Фраза подтверждена: открытый текст (легаси) и старые параметры scrypt
  // перезаписываем текущими. Иначе после повышения N старый хэш остался бы
  // навсегда, а открытая фраза — секретом на диске.
  const phraseNeedsPlaintextMigration = !isRecoveryPhraseHash(
    storedUser.recoveryPhrase,
  );
  const phraseNeedsParamMigration =
    isRecoveryPhraseHash(storedUser.recoveryPhrase) &&
    !isCurrentScryptParams(storedUser.recoveryPhrase);
  if (phraseNeedsPlaintextMigration || phraseNeedsParamMigration) {
    try {
      await withDataLock(async () => {
        const fresh = await getStoredUser(uid);
        if (!fresh?.recoveryPhrase) return;
        const freshIsPlaintext = !isRecoveryPhraseHash(fresh.recoveryPhrase);
        if (!freshIsPlaintext && isCurrentScryptParams(fresh.recoveryPhrase)) {
          return;
        }
        const valueToHash = freshIsPlaintext
          ? fresh.recoveryPhrase
          : recoveryPhraseInput;
        await writeStoredUser(uid, {
          ...fresh,
          recoveryPhrase: await hashRecoveryPhraseAsync(valueToHash),
          updatedAt: new Date().toISOString(),
        });
      });
    } catch (e) {
      // Не мешаем восстановлению: фраза совпала, миграция повторится позже
      // (в том числе стартовой проверкой `hashLegacyRecoveryPhrases`).
      logFailure('recovery.phrase.migrate.failed', e, { uid });
    }
  }

  return { success: true, user: toLocalUser(storedUser) };
}
