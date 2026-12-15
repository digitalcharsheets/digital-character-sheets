import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  readHistory,
  saveCharacterToServer,
  updateCharacterOnServer,
} from '@/lib/characters';
import { newUid } from '@/lib/ids';
import type { Character } from '@/lib/types';

import {
  createUserFolder,
  makeCharacter,
  removeDir,
  useTempDataDir,
} from '@tests/support';

/**
 * Сценарий одной редакции живёт рядом с ней: запись журнала опыта DH2
 * подписывается текстом игрока (`ref`), а не id вида `award:…`. Общий
 * пайплайн истории проверяется в `tests/unit/history-recording.test.ts`.
 */
let dataDir: string;
let uid: string;

beforeEach(async () => {
  dataDir = useTempDataDir();
  uid = newUid();
  await createUserFolder(uid, 'dh2-history-user', 'DH2 History');
});

afterEach(() => {
  removeDir(dataDir);
});

describe('history recording: DH2', () => {
  it('подписывает добавленную запись журнала опыта текстом игрока', async () => {
    const dh2 = makeCharacter('dh2', { id: 'dh2-history' }) as Character;
    await saveCharacterToServer(uid, dh2);
    const award = {
      id: 'award:1797275266372',
      kind: 'award',
      ref: 'Конец партии',
      cost: 100,
      createdAt: '2026-12-14T19:07:46.000Z',
    };

    await updateCharacterOnServer(uid, dh2.id, {
      experience: 100,
      experienceLog: [award],
    });

    const read = await readHistory(uid, dh2.id);
    const last = read.revisions[read.revisions.length - 1];
    expect(last.changes).toContainEqual(
      expect.objectContaining({
        kind: 'added',
        path: 'experienceLog',
        key: award.id,
        label: 'Конец партии',
      }),
    );
  });
});
