import fs from 'fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as partyCharacterGet } from '@/app/api/parties/[id]/characters/[memberId]/[characterId]/route';
import { GET as rosterGet } from '@/app/api/parties/[id]/characters/route';
import { GET as partyGet } from '@/app/api/parties/[id]/route';
import { replaceMemberGrants } from '@/lib/parties/grants';
import { readPartyRecord, updateParty } from '@/lib/parties/store';

import { readJson, removeDir, userPaths, useTempDataDir } from '@tests/support';
import { cookieFor } from '@tests/support/character-flows';
import { req } from '@tests/support/http';
import { createPartyWithDisplayGrants } from '@tests/support/party-display-grants';

const API = 'http://localhost/api/parties';

let dataDir: string;

interface RosterResponse {
  success: boolean;
  members: Array<{ id: string; displayName: string; role: string }>;
  characters: Array<{
    memberId: string;
    characterId: string;
    characterName: string | null;
    kind: string;
    active: boolean;
    available: boolean;
    memberName: string;
    mode: string;
  }>;
}

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

function characterParams(id: string, memberId: string, characterId: string) {
  return { params: Promise.resolve({ id, memberId, characterId }) };
}

async function setupParty() {
  const { gm, playerA, playerB, party } =
    await createPartyWithDisplayGrants('roster');
  const memberA = party.members.find((member) => member.uid === playerA.uid)!;
  const memberB = party.members.find((member) => member.uid === playerB.uid)!;
  const memberGm = party.members.find((member) => member.uid === gm.uid)!;
  return { gm, playerA, playerB, party, memberA, memberB, memberGm };
}

async function getRoster(id: string, uid: string) {
  const response = await rosterGet(
    req(`${API}/${id}/characters`, 'GET', {
      cookie: cookieFor(uid).cookie,
    }),
    paramsFor(id),
  );
  return { response, body: (await response.json()) as RosterResponse };
}

async function getCharacter(
  id: string,
  uid: string,
  memberId: string,
  characterId: string,
) {
  const response = await partyCharacterGet(
    req(`${API}/${id}/characters/${memberId}/${characterId}`, 'GET', {
      cookie: cookieFor(uid).cookie,
    }),
    characterParams(id, memberId, characterId),
  );
  return { response, body: await response.json() };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('GET /api/parties/[id]/characters', () => {
  it('мастер видит все визитки, игрок — свои и видимых NPC', async () => {
    const { gm, playerA, playerB, party, memberA, memberGm } =
      await setupParty();

    const gmRoster = await getRoster(party.id, gm.uid);
    expect(gmRoster.response.status).toBe(200);
    expect(gmRoster.body.members).toHaveLength(3);
    expect(gmRoster.body.characters).toHaveLength(4);
    expect(JSON.stringify(gmRoster.body)).not.toContain(gm.uid);
    expect(JSON.stringify(gmRoster.body)).not.toContain(playerA.uid);
    expect(JSON.stringify(gmRoster.body)).not.toContain(playerB.uid);

    const playerRoster = await getRoster(party.id, playerA.uid);
    expect(playerRoster.response.status).toBe(200);
    expect(playerRoster.body.members).toHaveLength(3);
    expect(
      playerRoster.body.characters.map((entry) => entry.characterId).sort(),
    ).toEqual(['char-a', 'char-gm']);
    expect(playerRoster.body.characters).not.toContainEqual(
      expect.objectContaining({
        memberId: memberGm.id,
        characterId: 'char-secret',
      }),
    );

    // Игрок не получает флаг чужого листа и не видит чужую визитку.
    expect(
      playerRoster.body.characters.some(
        (entry) => entry.characterId === 'char-b',
      ),
    ).toBe(false);
    expect(
      playerRoster.body.characters.find(
        (entry) => entry.characterId === 'char-a',
      ),
    ).toMatchObject({ memberId: memberA.id, active: true, available: true });

    // Видимый NPC тоже только визитка: игрок не открывает чужой лист, даже
    // если мастер включил показ карточки игрокам.
    expect(
      playerRoster.body.characters.find(
        (entry) => entry.characterId === 'char-gm',
      ),
    ).toMatchObject({ kind: 'npc', mode: 'summary', available: true });
  });

  it('скрывает состав при playersSeeRoster=false, но оставляет себя', async () => {
    const { playerA, party } = await setupParty();
    await updateParty(party.id, (record) => ({
      ...record,
      settings: { ...record.settings, playersSeeRoster: false },
    }));

    const roster = await getRoster(party.id, playerA.uid);
    expect(roster.body.members).toHaveLength(1);
    expect(roster.body.members[0].id).toBeTruthy();
  });
  it('карточка стола считает по видимым составу и грантам', async () => {
    const { gm, playerA, party } = await setupParty();
    const detail = async (uid: string) => {
      const response = await partyGet(
        req(`${API}/${party.id}`, 'GET', { cookie: cookieFor(uid).cookie }),
        paramsFor(party.id),
      );
      expect(response.status).toBe(200);
      return (await response.json()) as {
        party: { memberCount: number; grantCount: number };
      };
    };

    const gmView = await detail(gm.uid);
    expect(gmView.party).toMatchObject({ memberCount: 3, grantCount: 4 });

    // Игроку видны свои листы и видимый NPC; чужие PC и скрытые строки
    // состава в счётчики не попадают — иначе шапка обещает больше, чем есть
    // на вкладках.
    const playerView = await detail(playerA.uid);
    const roster = await getRoster(party.id, playerA.uid);
    expect(playerView.party.memberCount).toBe(roster.body.members.length);
    expect(playerView.party.grantCount).toBe(roster.body.characters.length);
    expect(playerView.party.grantCount).toBe(2);

    await updateParty(party.id, (record) => ({
      ...record,
      settings: { ...record.settings, playersSeeRoster: false },
    }));
    const hidden = await detail(playerA.uid);
    const hiddenRoster = await getRoster(party.id, playerA.uid);
    expect(hidden.party.memberCount).toBe(1);
    expect(hidden.party.grantCount).toBe(hiddenRoster.body.characters.length);
  });
});

describe('GET /api/parties/[id]/characters/[memberId]/[characterId]', () => {
  it('отдаёт свой лист и вырезает закрытые разделы', async () => {
    const { playerA, party, memberA } = await setupParty();
    const { response, body } = await getCharacter(
      party.id,
      playerA.uid,
      memberA.id,
      'char-a',
    );
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      mode: 'sheet',
      permissions: { notes: false },
    });
    expect(body.character.id).toBe('char-a');
    expect(body.character).not.toHaveProperty('notes');
    expect(body.character).not.toHaveProperty('userId');
    expect(JSON.stringify(body)).not.toContain(playerA.uid);
  });

  it('чужой лист — только карточка, у мастера свой NPC открыт', async () => {
    const { gm, playerA, party, memberB, memberGm } = await setupParty();

    const foreign = await getCharacter(
      party.id,
      playerA.uid,
      memberB.id,
      'char-b',
    );
    expect(foreign.response.status).toBe(404);

    const hiddenNpc = await getCharacter(
      party.id,
      playerA.uid,
      memberGm.id,
      'char-secret',
    );
    expect(hiddenNpc.response.status).toBe(404);

    const visibleNpc = await getCharacter(
      party.id,
      playerA.uid,
      memberGm.id,
      'char-gm',
    );
    // Виден игрокам только как карточка: полный лист чужого персонажа не
    // открывается даже при `mode: 'sheet'`.
    expect(visibleNpc.response.status).toBe(403);
    expect(visibleNpc.body).toMatchObject({ reason: 'summary_only' });

    // Мастер открывает свой NPC полностью — и видимого, и скрытого.
    for (const characterId of ['char-gm', 'char-secret']) {
      const own = await getCharacter(
        party.id,
        gm.uid,
        memberGm.id,
        characterId,
      );
      expect(own.response.status).toBe(200);
      expect(own.body).toMatchObject({ mode: 'sheet' });
    }
  });

  it('mode summary закрывает полный лист, blocked owner — 403', async () => {
    const { gm, playerA, playerB, party, memberA, memberB } =
      await setupParty();

    const before = (await readPartyRecord(party.id))!;
    await replaceMemberGrants({
      partyId: party.id,
      actorUid: playerA.uid,
      grants: [{ characterId: 'char-a', mode: 'summary' }],
      expectedGrantsRev: before.grantsRev,
    });

    const summary = await getCharacter(
      party.id,
      playerA.uid,
      memberA.id,
      'char-a',
    );
    expect(summary.response.status).toBe(403);
    expect(summary.body).toMatchObject({ reason: 'summary_only' });

    // Блокировка владельца закрывает его лист даже мастеру.
    const file = userPaths(dataDir, playerB.uid).userFile;
    fs.writeFileSync(
      file,
      JSON.stringify({ ...readJson(file), isBlocked: true }),
    );
    const blocked = await getCharacter(party.id, gm.uid, memberB.id, 'char-b');
    expect(blocked.response.status).toBe(403);
    expect(blocked.body).toMatchObject({ reason: 'owner_unavailable' });
  });
});
