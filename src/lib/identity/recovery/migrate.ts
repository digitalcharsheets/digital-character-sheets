import { withDataLock } from '../../data-lock';
import {
  hashRecoveryPhraseAsync,
  isRecoveryPhraseHash,
} from '../../security/phrase';
import { scanUserRecords, writeStoredUser } from '../../user-schema';
import { getStoredUser } from '../account/profile';

export interface HashLegacyPhrasesReport {
  total: number;
  updated: number;
  issues: string[];
}

/**
 * Стартовая миграция: перевести открытые recovery-фразы в хэши.
 *
 * Без неё фразами, заданными до появления хэширования, можно «поделиться»
 * вместе с копией `user.json` — а файл профиля уезжает в бэкапы и копии
 * data-dir. Миграция идемпотентна: значения-хэши и отсутствующие фразы не
 * трогаются.
 */
export async function hashLegacyRecoveryPhrases(): Promise<HashLegacyPhrasesReport> {
  const { records, issues } = await scanUserRecords();
  const report: HashLegacyPhrasesReport = {
    total: records.length,
    updated: 0,
    issues: [...issues],
  };

  for (const record of records) {
    const phrase = record.user.recoveryPhrase;
    if (!phrase || isRecoveryPhraseHash(phrase)) continue;

    try {
      await withDataLock(async () => {
        const fresh = await getStoredUser(record.uid);
        if (
          !fresh?.recoveryPhrase ||
          isRecoveryPhraseHash(fresh.recoveryPhrase)
        )
          return;
        await writeStoredUser(record.uid, {
          ...fresh,
          recoveryPhrase: await hashRecoveryPhraseAsync(fresh.recoveryPhrase),
          updatedAt: new Date().toISOString(),
        });
        report.updated += 1;
      });
    } catch (error) {
      report.issues.push(
        `users/${record.uid}: не удалось захешировать recovery-фразу (${error instanceof Error ? error.message : 'unknown'})`,
      );
    }
  }

  return report;
}
