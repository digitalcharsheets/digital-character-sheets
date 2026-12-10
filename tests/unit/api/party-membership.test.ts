import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as leavePost } from '@/app/api/parties/[id]/leave/route';
import { DELETE as memberDelete } from '@/app/api/parties/[id]/members/[memberId]/route';
import { newGrantId } from '@/lib/parties/ids';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { readPartyRecord, updateParty } from '@/lib/parties/store';
import {
  getCharacterFromServer,
  saveCharacterToServer,
} from '@/lib/server-storage';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { jsonRequest, req } from '@tests/support/http';
import {
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';

/**
 * Выход игрока и удаление участника мастером: членство и гранты снимаются,
 * листы остаются у владельца; gm уйти или быть удалённым не может. Архивный
 * стол не блокирует членство — read-only относится к контенту.
 */

const API = 'http://localhost/api/parties';
const SYSTEM = PARTY_TEST_SYSTEM;

let dataDir: string;

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

function memberParams(id: string, memberId: string) {
  return { params: Promise.resolve({ id, memberId }) };
}

async function seed() {
  const gm = await register('membership-gm');
  const player = await register('membership-player');
  const party: PartyRecordV1 = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: player.uid,
  });
  const playerMember = party.members.find(
    (member) => member.uid === player.uid,
  )!;
  await saveCharacterToServer(
    player.uid,
    makeCharacter(SYSTEM, { id: 'char-a', name: 'Player sheet' }),
  );
  await updateParty(party.id, (record) => ({
    ...record,
    grants: [
      ...record.grants,
      {
        id: newGrantId(),
        memberId: playerMember.id,
        characterId: 'char-a',
        mode: 'sheet',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS },
        kind: 'pc',
        active: true,
        visibleToPlayers: false,
        updatedAt: new Date().toISOString(),
      },
    ],
    grantsRev: record.grantsRev + 1,
  }));
  return { gm, player, party, playerMember };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('POST /api/parties/[id]/leave', () => {
  it('игрок выходит: членство и гранты сняты, лист остался', async () => {
    const { player, party } = await seed();
    const response = await leavePost(
      jsonRequest(
        `${API}/${party.id}/leave`,
        'POST',
        {},
        { cookie: cookieFor(player.uid).cookie },
      ),
      paramsFor(party.id),
    );
    expect(response.status).toBe(200);

    const record = (await readPartyRecord(party.id))!;
    expect(record.members.map((member) => member.uid)).not.toContain(
      player.uid,
    );
    expect(record.grants).toHaveLength(0);
    expect(await getCharacterFromServer(player.uid, 'char-a')).not.toBeNull();

    // Повторный выход — уже не участник: 404, не 500.
    const again = await leavePost(
      jsonRequest(
        `${API}/${party.id}/leave`,
        'POST',
        {},
        { cookie: cookieFor(player.uid).cookie },
      ),
      paramsFor(party.id),
    );
    expect(again.status).toBe(404);
  });

  it('владелец-gm уйти не может', async () => {
    const { gm, party } = await seed();
    const response = await leavePost(
      jsonRequest(
        `${API}/${party.id}/leave`,
        'POST',
        {},
        { cookie: cookieFor(gm.uid).cookie },
      ),
      paramsFor(party.id),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      reason: 'owner_cannot_leave',
    });
  });

  it('архивный стол не блокирует выход', async () => {
    const { player, party } = await seed();
    await updateParty(party.id, (record) => ({
      ...record,
      archivedAt: new Date().toISOString(),
      archivedBy: record.ownerUid,
    }));
    const response = await leavePost(
      jsonRequest(
        `${API}/${party.id}/leave`,
        'POST',
        {},
        { cookie: cookieFor(player.uid).cookie },
      ),
      paramsFor(party.id),
    );
    expect(response.status).toBe(200);
  });
});

describe('DELETE /api/parties/[id]/members/[memberId]', () => {
  it('мастер убирает игрока: гранты сняты, лист жив', async () => {
    const { gm, player, party, playerMember } = await seed();
    const response = await memberDelete(
      req(
        `${API}/${party.id}/members/${playerMember.id}`,
        'DELETE',
        cookieFor(gm.uid),
      ),
      memberParams(party.id, playerMember.id),
    );
    expect(response.status).toBe(200);

    const record = (await readPartyRecord(party.id))!;
    expect(record.members).toHaveLength(1);
    expect(record.members[0].role).toBe('gm');
    expect(record.grants).toHaveLength(0);
    expect(await getCharacterFromServer(player.uid, 'char-a')).not.toBeNull();
  });

  it('себя и gm убрать нельзя, чужой игрок не управляет', async () => {
    const { gm, player, party } = await seed();
    const gmMember = party.members.find((member) => member.uid === gm.uid)!;

    const self = await memberDelete(
      req(
        `${API}/${party.id}/members/${gmMember.id}`,
        'DELETE',
        cookieFor(gm.uid),
      ),
      memberParams(party.id, gmMember.id),
    );
    expect(self.status).toBe(403);
    expect(await self.json()).toMatchObject({ reason: 'cannot_remove_gm' });

    const byPlayer = await memberDelete(
      req(
        `${API}/${party.id}/members/${gmMember.id}`,
        'DELETE',
        cookieFor(player.uid),
      ),
      memberParams(party.id, gmMember.id),
    );
    expect(byPlayer.status).toBe(403);
    expect(await byPlayer.json()).toMatchObject({ reason: 'gm_required' });
  });

  it('несуществующий участник — 404', async () => {
    const { gm, party } = await seed();
    const response = await memberDelete(
      req(
        `${API}/${party.id}/members/m_0000000000`,
        'DELETE',
        cookieFor(gm.uid),
      ),
      memberParams(party.id, 'm_0000000000'),
    );
    expect(response.status).toBe(404);
  });
});
