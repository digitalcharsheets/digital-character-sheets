import fs from 'fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  deleteCharacterFromServer,
  readHistory,
  saveCharacterToServer,
  updateCharacterOnServer,
} from '@/lib/characters';
import { newUid } from '@/lib/ids';
import { getHistoryFile } from '@/lib/storage';
import type { Character } from '@/lib/types';

import {
  createUserFolder,
  makeCharacter,
  removeDir,
  useTempDataDir,
} from '@tests/support';

const CHARACTER_ID = 'char-1';

let dataDir: string;
let uid: string;

function character(): Character {
  return makeCharacter('dnd5e', { id: CHARACTER_ID }) as Character;
}

beforeEach(async () => {
  dataDir = useTempDataDir();
  uid = newUid();
  await createUserFolder(uid, 'history-user', 'History');
  await saveCharacterToServer(uid, character());
});

afterEach(() => {
  removeDir(dataDir);
});

describe('history recording', () => {
  it('создаёт маркер при создании листа', async () => {
    const read = await readHistory(uid, CHARACTER_ID);

    expect(read.revisions).toHaveLength(1);
    expect(read.revisions[0].source).toBe('create');
    expect(read.revisions[0].changes).toEqual([]);
  });

  it('записывает diff успешного PUT', async () => {
    const current = character();
    const stats = current.stats as Record<string, number>;
    await updateCharacterOnServer(uid, CHARACTER_ID, {
      stats: { ...stats, strength: 18 },
    });

    const read = await readHistory(uid, CHARACTER_ID);
    expect(read.revisions).toHaveLength(2);
    const last = read.revisions[1];
    expect(last.source).toBe('save');
    expect(last.changes).toContainEqual({
      kind: 'changed',
      path: 'stats.strength',
      before: { value: 10 },
      after: { value: 18 },
    });
  });

  it('rev растёт при записи, но в diff истории не попадает', async () => {
    await updateCharacterOnServer(uid, CHARACTER_ID, { name: 'Renamed' });

    const read = await readHistory(uid, CHARACTER_ID);
    const last = read.revisions[read.revisions.length - 1];
    expect(last.source).toBe('save');
    // Счётчик штампуется после diff: иначе каждая правка давала бы «rev 1 → 2».
    expect(JSON.stringify(last.changes)).not.toContain('"rev"');
    expect(last.changes).toContainEqual({
      kind: 'changed',
      path: 'name',
      before: { value: 'Test Character' },
      after: { value: 'Renamed' },
    });
  });

  it('не пишет ревизию для пустого патча и stale-записи', async () => {
    await updateCharacterOnServer(uid, CHARACTER_ID, {
      name: 'Test Character',
    });
    expect((await readHistory(uid, CHARACTER_ID)).revisions).toHaveLength(1);

    await updateCharacterOnServer(
      uid,
      CHARACTER_ID,
      { name: 'Fresh' },
      { writeToken: { page: 'page-1', seq: 2 } },
    );
    const afterFresh = await readHistory(uid, CHARACTER_ID);
    expect(afterFresh.revisions).toHaveLength(2);

    await updateCharacterOnServer(
      uid,
      CHARACTER_ID,
      { name: 'Stale' },
      { writeToken: { page: 'page-1', seq: 1 } },
    );
    const afterStale = await readHistory(uid, CHARACTER_ID);
    expect(afterStale.revisions).toHaveLength(2);
  });

  it('подписывает добавленную запись журнала опыта DH2 текстом игрока', async () => {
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

  it('удаляет историю вместе с листом', async () => {
    const file = getHistoryFile(uid, CHARACTER_ID);
    expect(file).not.toBeNull();
    expect(fs.existsSync(file!)).toBe(true);

    expect(await deleteCharacterFromServer(uid, CHARACTER_ID)).toBe(true);
    expect(fs.existsSync(file!)).toBe(false);
    expect((await readHistory(uid, CHARACTER_ID)).revisions).toHaveLength(0);
  });
});
