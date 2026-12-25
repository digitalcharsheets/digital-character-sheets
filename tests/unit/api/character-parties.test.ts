import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as characterPartiesGet } from '@/app/api/characters/[id]/parties/route';
import {
  createParty,
  replaceMemberGrants,
  updateParty,
  type PartyRecordV1,
} from '@/lib/parties';
import { newMemberId } from '@/lib/storage/shared';

import {
  makeCharacter,
  pluginIds,
  removeDir,
  useTempDataDir,
} from '@tests/support';
import {
  cookieFor,
  createCharacter,
  register,
} from '@tests/support/character-flows';

const NOW_ISO = new Date('2026-05-12T18:00:00.000Z').toISOString();
/** Первый установленный плагин: тест не выбирает конкретную редакцию. */
const SYSTEM = pluginIds()[0];

let dataDir: string;

async function addPlayer(
  party: PartyRecordV1,
  uid: string,
  displayName: string,
): Promise<PartyRecordV1> {
  return (await updateParty(party.id, (current) => ({
    ...current,
    members: [
      ...current.members,
      {
        id: newMemberId(),
        uid,
        role: 'player',
        displayName,
        joinedAt: NOW_ISO,
      },
    ],
  })))!;
}

async function makeParty(
  gmUid: string,
  gmName: string,
  name: string,
  playerUid: string,
  playerName: string,
  description = '',
): Promise<PartyRecordV1> {
  const party = await createParty({
    name,
    description,
    systemId: SYSTEM,
    ownerUid: gmUid,
    ownerDisplayName: gmName,
  });
  return addPlayer(party, playerUid, playerName);
}

async function getParties(characterId: string, cookie: string) {
  const response = await characterPartiesGet(
    new Request(`http://localhost/api/characters/${characterId}/parties`, {
      headers: { cookie },
    }),
    { params: Promise.resolve({ id: characterId }) },
  );
  return { response, body: await response.json() };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('GET /api/characters/[id]/parties', () => {
  it('возвращает владельцу столы без uid и с данными multi-table', async () => {
    const owner = await register('party-owner');
    const gm = await register('party-gm');
    const created = await createCharacter(
      owner.uid,
      makeCharacter(SYSTEM, { name: 'Hero' }),
    );
    expect(created.status).toBe(201);
    const characterId = created.body.id as string;

    const party = await makeParty(
      gm.uid,
      gm.displayName,
      'Стол A',
      owner.uid,
      owner.displayName,
      'Описание A',
    );
    const granted = await replaceMemberGrants({
      partyId: party.id,
      actorUid: owner.uid,
      grants: [{ characterId }],
      expectedGrantsRev: party.grantsRev,
    });
    expect(granted.ok).toBe(true);

    const { response, body } = await getParties(
      characterId,
      cookieFor(owner.uid).cookie,
    );
    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.limit).toBe(10);
    expect(body.activeCount).toBe(1);
    expect(body.parties).toEqual([
      {
        id: party.id,
        name: 'Стол A',
        description: 'Описание A',
        systemId: SYSTEM,
        role: 'player',
        archivedAt: null,
        active: true,
        mode: 'sheet',
        kind: 'pc',
      },
    ]);
    // Ни uid владельца листа, ни uid мастера в ответ не попадают.
    const raw = JSON.stringify(body);
    expect(raw).not.toContain(owner.uid);
    expect(raw).not.toContain(gm.uid);
  });

  it('видит несколько столов, архив и неактивную привязку', async () => {
    const owner = await register('party-owner-2');
    const gm = await register('party-gm-2');
    const firstCharacter = await createCharacter(
      owner.uid,
      makeCharacter(SYSTEM, { name: 'Hero' }),
    );
    const secondCharacter = await createCharacter(
      owner.uid,
      makeCharacter(SYSTEM, { name: 'Second' }),
    );
    const characterId = firstCharacter.body.id as string;
    const secondId = secondCharacter.body.id as string;

    const active = await makeParty(
      gm.uid,
      gm.displayName,
      'Активный',
      owner.uid,
      owner.displayName,
    );
    await replaceMemberGrants({
      partyId: active.id,
      actorUid: owner.uid,
      grants: [{ characterId }],
      expectedGrantsRev: active.grantsRev,
    });

    const second = await makeParty(
      gm.uid,
      gm.displayName,
      'Архивный',
      owner.uid,
      owner.displayName,
    );
    await replaceMemberGrants({
      partyId: second.id,
      actorUid: owner.uid,
      grants: [{ characterId: secondId }, { characterId }],
      expectedGrantsRev: second.grantsRev,
    });
    await updateParty(second.id, (current) => ({
      ...current,
      archivedAt: NOW_ISO,
      archivedBy: gm.uid,
    }));

    const { body } = await getParties(characterId, cookieFor(owner.uid).cookie);
    expect(body.parties).toHaveLength(2);
    // Список стабилен по имени, `active` остаётся внутренней пометкой;
    // архивный стол помечен и неактивен в нём.
    expect(body.parties[0]).toMatchObject({ id: active.id, active: true });
    expect(body.parties[1]).toMatchObject({
      id: second.id,
      active: false,
      archivedAt: NOW_ISO,
    });
    expect(body.activeCount).toBe(1);
  });

  it('мастер не получает список столов чужого листа', async () => {
    const owner = await register('party-owner-3');
    const gm = await register('party-gm-3');
    const created = await createCharacter(
      owner.uid,
      makeCharacter(SYSTEM, { name: 'Hero' }),
    );
    const characterId = created.body.id as string;

    const party = await makeParty(
      gm.uid,
      gm.displayName,
      'Стол',
      owner.uid,
      owner.displayName,
    );
    await replaceMemberGrants({
      partyId: party.id,
      actorUid: owner.uid,
      grants: [{ characterId }],
      expectedGrantsRev: party.grantsRev,
    });

    const { response, body } = await getParties(
      characterId,
      cookieFor(gm.uid).cookie,
    );
    expect(response.status).toBe(404);
    expect(body.reason).toBe('not_found');
  });

  it('без сессии — 401, с чужим id — 404', async () => {
    const owner = await register('party-owner-4');
    const created = await createCharacter(
      owner.uid,
      makeCharacter(SYSTEM, { name: 'Hero' }),
    );
    const characterId = created.body.id as string;

    const anonymous = await characterPartiesGet(
      new Request(`http://localhost/api/characters/${characterId}/parties`),
      { params: Promise.resolve({ id: characterId }) },
    );
    expect(anonymous.status).toBe(401);

    const { response } = await getParties(
      'char-missing',
      cookieFor(owner.uid).cookie,
    );
    expect(response.status).toBe(404);
  });
});
