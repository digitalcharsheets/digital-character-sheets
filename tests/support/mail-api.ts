import { afterEach, beforeEach } from 'vitest';

import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import { resetWriteSeqGuard } from '@/lib/server-storage';

import { removeDir, useTempDataDir } from './data-dir';
import {
  restoreMailEnv,
  saveMailEnv,
  writeMailConfig,
  type SavedMailEnv,
} from './mail-config';

/**
 * Общая обвязка API-тестов почты: временный data-dir, конфиг с включённым
 * каналом, сброс лимитера и seq-guard. Возвращает ленивый `dataDir`, чтобы
 * тест мог переписать конфиг (например, выключить почту).
 */
export interface MailApiTestContext {
  readonly dataDir: string;
}

export function setupMailApiTest(): MailApiTestContext {
  let dataDir = '';
  let savedEnv: SavedMailEnv;

  beforeEach(() => {
    dataDir = useTempDataDir();
    savedEnv = saveMailEnv();
    resetAuthRateLimits();
    resetWriteSeqGuard();
    writeMailConfig(dataDir, true);
  });

  afterEach(() => {
    removeDir(dataDir);
    resetWriteSeqGuard();
    restoreMailEnv(savedEnv);
  });

  return {
    get dataDir() {
      return dataDir;
    },
  };
}
