import { afterEach, beforeEach } from 'vitest';

import { newUid } from '@/lib/ids';
import { createParty } from '@/lib/parties/store';

import { removeDir, useTempDataDir as tempDataDir } from '@tests/support';

/**
 * Общий стенд тестов приглашений: временный data-dir, ключ HMAC из env и
 * стол одного мастера. Вынесен, чтобы тесты общего и именных кодов не
 * копировали одну и ту же обвязку (и не расходились в ключе).
 */
export const INVITE_TEST_NOW = Date.parse('2026-05-12T18:00:00.000Z');
export const INVITE_TEST_DAY = 24 * 60 * 60 * 1000;

export function setupInviteFixtures() {
  let dataDir = '';
  // Владелец доступен тесту через `state`: beforeEach фикстуры выполняется
  // раньше собственного beforeEach файла, поэтому тест может сохранить uid.
  const state = { gmUid: '' };

  beforeEach(() => {
    dataDir = tempDataDir();
    state.gmUid = newUid();
    delete process.env.DCS_INVITE_KEY;
  });

  afterEach(() => {
    removeDir(dataDir);
    delete process.env.DCS_INVITE_KEY;
  });

  return {
    state,
    makeParty: () =>
      createParty({
        name: 'Стол',
        systemId: 'test-system',
        ownerUid: state.gmUid,
        ownerDisplayName: 'GM',
        nowMs: INVITE_TEST_NOW,
      }),
  };
}
