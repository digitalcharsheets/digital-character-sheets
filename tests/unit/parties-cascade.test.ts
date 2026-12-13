import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DELETE as purgeTrashEntryRoute } from '@/app/api/characters/trash/[id]/route';
import { GET as partyCharacterGet } from '@/app/api/parties/[id]/characters/[memberId]/[characterId]/route';
import { GET as rosterGet } from '@/app/api/parties/[id]/characters/route';
import { deleteUserByAdmin } from '@/lib/admin-users';
import {
  archiveCharacterFromServer,
  saveCharacterToServer,
  trashCharacterFromServer,
  unarchiveCharacterFromServer,
} from '@/lib/characters';
import { getPartyDir, getPartyTrashDir } from '@/lib/data-dir';
import { newUid } from '@/lib/ids';
import { readPartyRecord, replaceMemberGrants } from '@/lib/parties';
import { deleteUserAccount, registerUser } from '@/lib/server-auth';

import {
  makeCharacter,
  readJson,
  removeDir,
  useTempDataDir,
} from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { params, req } from '@tests/support/http';
import {
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';

/**
 * Каскады удаления аккаунта и архива листа.
 *
 * • удалённый uid-владелец: его столы уезжают в `.trash/parties`, чужие столы
 *   не удаляются;
 * • членство и гранты удалённого uid в чужих столах убираются, остальные
 *   участники остаются;
 * • архив листа гранты не разрушает: ростер помечает лист недоступным, чтение
 *   через стол отвечает 403/404, восстановление возвращает доступ.
 */

const PASSWORD = 'secret-pass-1234';
const PHRASE = 'amber cobalt lantern silver ember frost';
const API = 'http://localhost/api/parties';

interface MetaFile {
  version?: unknown;
  kind?: unknown;
  partyId?: unknown;
  ownerUid?: unknown;
  reason?: unknown;
}

interface RosterBody {
  characters: Array<{
    memberId: string;
    characterId: string;
    characterName: string | null;
    available: boolean;
  }>;
}

let dataDir: string;
let loginSeq = 0;

beforeEach(() => {
  dataDir = useTempDataDir();
  loginSeq = 0;
});

afterEach(() => {
  removeDir(dataDir);
});

async function createUser(prefix: string): Promise<string> {
  loginSeq += 1;
  const result = await registerUser(
    `${prefix}-${loginSeq}`,
    PASSWORD,
    `${prefix}-${loginSeq}`,
    PHRASE,
  );
  expect(result.success, JSON.stringify(result)).toBe(true);
  return result.user!.uid;
}

function trashEntries(): string[] {
  try {
    return fs.readdirSync(getPartyTrashDir());
  } catch {
    return [];
  }
}

function partyTrashMeta(partyId: string): MetaFile | null {
  const entry = trashEntries().find((name) => name.startsWith(`${partyId}-`));
  if (!entry) return null;
  return readJson<MetaFile>(path.join(getPartyTrashDir(), entry, 'meta.json'));
}

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

function characterParams(id: string, memberId: string, characterId: string) {
  return { params: Promise.resolve({ id, memberId, characterId }) };
}

async function getRoster(partyId: string, uid: string) {
  const response = await rosterGet(
    req(`${API}/${partyId}/characters`, 'GET', {
      cookie: cookieFor(uid).cookie,
    }),
    paramsFor(partyId),
  );
  return { response, body: (await response.json()) as RosterBody };
}

async function getCharacter(
  partyId: string,
  uid: string,
  memberId: string,
  characterId: string,
) {
  const response = await partyCharacterGet(
    req(`${API}/${partyId}/characters/${memberId}/${characterId}`, 'GET', {
      cookie: cookieFor(uid).cookie,
    }),
    characterParams(partyId, memberId, characterId),
  );
  return { response, body: await response.json() };
}

describe('каскад удаления аккаунта', () => {
  it('уносит свои столы в .trash/parties и убирает членство в чужих', async () => {
    const uid = await createUser('cascade-self');
    const other = newUid();
    const owned = await createPartyWithPlayer({
      ownerUid: uid,
      playerUid: other,
      name: 'Свой стол',
    });
    const foreign = await createPartyWithPlayer({
      ownerUid: other,
      playerUid: uid,
      name: 'Чужой стол',
    });
    const untouched = await createPartyWithPlayer({
      ownerUid: other,
      playerUid: newUid(),
      name: 'Нейтральный',
    });

    // У удалённого игрока есть лист и грант в чужом столе: грант обязан
    // исчезнуть вместе с членством, иначе в записи остался бы висячий memberId.
    await saveCharacterToServer(
      uid,
      makeCharacter(PARTY_TEST_SYSTEM, {
        id: 'cascade-sheet',
        name: 'Герой',
        userId: uid,
      }),
    );
    const current = (await readPartyRecord(foreign.id))!;
    await replaceMemberGrants({
      partyId: foreign.id,
      actorUid: uid,
      grants: [{ characterId: 'cascade-sheet' }],
      expectedGrantsRev: current.grantsRev,
    });

    const result = await deleteUserAccount(uid, PASSWORD);
    expect(result.success, JSON.stringify(result)).toBe(true);

    // Свой стол: каталога нет, метка в корзине помечает причину каскада.
    expect(await readPartyRecord(owned.id)).toBeNull();
    expect(fs.existsSync(getPartyDir(owned.id)!)).toBe(false);
    expect(partyTrashMeta(owned.id)).toMatchObject({
      version: 1,
      kind: 'party',
      partyId: owned.id,
      ownerUid: uid,
      reason: 'account_deleted',
    });

    // Чужой стол жив: владелец прежний, участника uid больше нет, грантов нет.
    const after = (await readPartyRecord(foreign.id))!;
    expect(after.ownerUid).toBe(other);
    expect(after.members.some((member) => member.uid === uid)).toBe(false);
    expect(after.grants).toHaveLength(0);
    expect(after.rev).toBeGreaterThan(current.rev);

    // Стол, где удалённого uid не было, не переписан.
    const neutral = (await readPartyRecord(untouched.id))!;
    expect(neutral.members.some((member) => member.uid === uid)).toBe(false);
    expect(neutral.ownerUid).toBe(other);
  });

  it('админское удаление запускает тот же каскад', async () => {
    const target = await createUser('cascade-admin');
    const owned = await createPartyWithPlayer({
      ownerUid: target,
      playerUid: newUid(),
      name: 'Стол админа',
    });

    const result = await deleteUserByAdmin(newUid(), target);
    expect(result.success, JSON.stringify(result)).toBe(true);

    expect(await readPartyRecord(owned.id)).toBeNull();
    expect(partyTrashMeta(owned.id)).toMatchObject({
      kind: 'party',
      ownerUid: target,
      reason: 'account_deleted',
    });
  });
});

describe('архив листа не разрушает грант', () => {
  it('ростер помечает лист недоступным, чтение — 403/404, restore возвращает доступ', async () => {
    const gm = await register('cascade-gm');
    const player = await register('cascade-player');
    const party = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
    });
    await saveCharacterToServer(
      player.uid,
      makeCharacter(PARTY_TEST_SYSTEM, {
        id: 'archive-grant',
        name: 'Грант',
        userId: player.uid,
      }),
    );
    const current = (await readPartyRecord(party.id))!;
    const member = current.members.find((item) => item.uid === player.uid)!;
    await replaceMemberGrants({
      partyId: party.id,
      actorUid: player.uid,
      grants: [{ characterId: 'archive-grant' }],
      expectedGrantsRev: current.grantsRev,
    });

    const before = await getRoster(party.id, gm.uid);
    expect(before.body.characters).toContainEqual(
      expect.objectContaining({
        memberId: member.id,
        characterId: 'archive-grant',
        characterName: 'Грант',
        available: true,
      }),
    );

    expect(
      await archiveCharacterFromServer(player.uid, 'archive-grant'),
    ).not.toBeNull();

    // Грант сохранён (архив обратим), но лист недоступен.
    const record = (await readPartyRecord(party.id))!;
    expect(
      record.grants.some((grant) => grant.characterId === 'archive-grant'),
    ).toBe(true);
    const archivedRoster = await getRoster(party.id, gm.uid);
    expect(
      archivedRoster.body.characters.find(
        (entry) => entry.characterId === 'archive-grant',
      ),
    ).toMatchObject({ available: false, characterName: null });
    const denied = await getCharacter(
      party.id,
      gm.uid,
      member.id,
      'archive-grant',
    );
    expect([403, 404]).toContain(denied.response.status);

    expect(
      await unarchiveCharacterFromServer(player.uid, 'archive-grant'),
    ).not.toBeNull();
    const restoredRoster = await getRoster(party.id, gm.uid);
    expect(
      restoredRoster.body.characters.find(
        (entry) => entry.characterId === 'archive-grant',
      ),
    ).toMatchObject({ available: true, characterName: 'Грант' });
    const allowed = await getCharacter(
      party.id,
      gm.uid,
      member.id,
      'archive-grant',
    );
    expect(allowed.response.status).toBe(200);
  });
});

describe('окончательная очистка листа снимает гранты', () => {
  it('purge после корзины убирает грант, ростер и слот лимита', async () => {
    const gm = await register('purge-gm');
    const player = await register('purge-player');
    const party = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
    });
    await saveCharacterToServer(
      player.uid,
      makeCharacter(PARTY_TEST_SYSTEM, {
        id: 'purge-grant',
        name: 'Удаляемый',
        userId: player.uid,
      }),
    );
    const current = (await readPartyRecord(party.id))!;
    await replaceMemberGrants({
      partyId: party.id,
      actorUid: player.uid,
      grants: [{ characterId: 'purge-grant' }],
      expectedGrantsRev: current.grantsRev,
    });

    // Архив и корзина обратимы — грант сохраняется (D10 ARCHIVE).
    await trashCharacterFromServer(player.uid, 'purge-grant');
    const trashed = (await readPartyRecord(party.id))!;
    expect(
      trashed.grants.some((grant) => grant.characterId === 'purge-grant'),
    ).toBe(true);

    // Гранты снимает HTTP-адаптер: у системы листов нет ребра в parties.
    const purgedResponse = await purgeTrashEntryRoute(
      req('http://localhost/api/characters/trash/purge-grant', 'DELETE', {
        cookie: cookieFor(player.uid).cookie,
      }),
      params('purge-grant'),
    );
    expect(purgedResponse.status).toBe(200);
    const purged = (await readPartyRecord(party.id))!;
    expect(
      purged.grants.some((grant) => grant.characterId === 'purge-grant'),
    ).toBe(false);
    const roster = await getRoster(party.id, gm.uid);
    expect(
      roster.body.characters.find(
        (entry) => entry.characterId === 'purge-grant',
      ),
    ).toBeUndefined();
  });
});
