import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import {
  canReadCharacter,
  canReadParty,
  findGrant,
  findMember,
  getPartyForMember,
  requireGm,
  resolveMemberDisplayName,
} from '@/lib/parties/access';
import { newGrantId, newMemberId } from '@/lib/parties/ids';
import {
  createPartyRecord,
  type PartyGrantRecord,
  type PartyMemberRecord,
  type PartyRecordV1,
} from '@/lib/parties/record';
import { createParty, updateParty } from '@/lib/parties/store';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';

import { createUserFolder, removeDir, useTempDataDir } from '@tests/support';

const NOW = Date.parse('2026-05-12T18:00:00.000Z');
const NOW_ISO = new Date(NOW).toISOString();
/** Не настоящая редакция: проверяется доступ, а не правила игры. */
const SYSTEM_ID = 'test-system';

let dataDir: string;
let ownerUid: string;
let playerUid: string;
let ownerMember: PartyMemberRecord;
let playerMember: PartyMemberRecord;

function grant(
  memberId: string,
  characterId: string,
  overrides: Partial<PartyGrantRecord> = {},
): PartyGrantRecord {
  return {
    id: newGrantId(),
    memberId,
    characterId,
    mode: 'sheet',
    permissions: { ...DEFAULT_SHARE_PERMISSIONS },
    kind: 'pc',
    active: false,
    visibleToPlayers: false,
    updatedAt: NOW_ISO,
    ...overrides,
  };
}

function partyWithGrants(): PartyRecordV1 {
  const base = createPartyRecord({
    name: 'Стол',
    systemId: SYSTEM_ID,
    ownerUid,
    ownerDisplayName: 'Master',
    nowMs: NOW,
  });
  return {
    ...base,
    members: [ownerMember, playerMember],
    grants: [
      grant(playerMember.id, 'char-pc', { active: true }),
      grant(ownerMember.id, 'char-npc', {
        kind: 'npc',
        visibleToPlayers: true,
      }),
      grant(ownerMember.id, 'char-secret', {
        kind: 'npc',
        visibleToPlayers: false,
      }),
    ],
  };
}

beforeEach(() => {
  dataDir = useTempDataDir();
  ownerUid = newUid();
  playerUid = newUid();
  ownerMember = {
    id: newMemberId(),
    uid: ownerUid,
    role: 'gm',
    displayName: 'Master',
    joinedAt: NOW_ISO,
  };
  playerMember = {
    id: newMemberId(),
    uid: playerUid,
    role: 'player',
    displayName: 'Player',
    joinedAt: NOW_ISO,
  };
});

afterEach(() => {
  removeDir(dataDir);
});

describe('матрица доступа', () => {
  it('находит участника и грант только по своим id', () => {
    const party = partyWithGrants();
    expect(findMember(party, ownerUid)?.id).toBe(ownerMember.id);
    expect(findMember(party, playerUid)?.id).toBe(playerMember.id);
    expect(findMember(party, newUid())).toBeNull();

    expect(findGrant(party, playerMember.id, 'char-pc')?.characterId).toBe(
      'char-pc',
    );
    expect(findGrant(party, playerMember.id, 'char-nope')).toBeNull();
    expect(findGrant(party, ownerMember.id, 'char-pc')).toBeNull();
  });

  it('мастер — только владелец с ролью gm', () => {
    const party = partyWithGrants();
    expect(requireGm(party, ownerUid)).toBe(true);
    expect(requireGm(party, playerUid)).toBe(false);
    expect(requireGm(party, newUid())).toBe(false);
    expect(canReadParty(party, playerUid)).toBe(true);
    expect(canReadParty(party, newUid())).toBe(false);
  });

  it('игрок читает себя, но не чужой PC; мастер читает по гранту', () => {
    const party = partyWithGrants();

    expect(
      canReadCharacter(party, playerUid, playerMember.id, 'char-pc'),
    ).not.toBeNull();
    expect(
      canReadCharacter(party, ownerUid, playerMember.id, 'char-pc'),
    ).not.toBeNull();
    expect(
      canReadCharacter(party, playerUid, ownerMember.id, 'char-pc'),
    ).toBeNull();
    expect(
      canReadCharacter(party, newUid(), playerMember.id, 'char-pc'),
    ).toBeNull();

    // Гранта нет — не помогает ни роль, ни знание characterId.
    const withoutGrant = { ...party, grants: [] };
    expect(
      canReadCharacter(withoutGrant, ownerUid, playerMember.id, 'char-pc'),
    ).toBeNull();
  });

  it('NPC виден игроку только при visibleToPlayers', () => {
    const party = partyWithGrants();
    expect(
      canReadCharacter(party, ownerUid, ownerMember.id, 'char-npc'),
    ).not.toBeNull();
    expect(
      canReadCharacter(party, playerUid, ownerMember.id, 'char-npc'),
    ).not.toBeNull();
    expect(
      canReadCharacter(party, playerUid, ownerMember.id, 'char-secret'),
    ).toBeNull();
  });

  it('отдаёт актуальное имя участника и переживает удалённый профиль', async () => {
    await createUserFolder(playerUid, 'player-login', 'Новое имя');
    expect(await resolveMemberDisplayName(playerMember)).toBe('Новое имя');

    const ghost = { ...playerMember, uid: newUid() };
    expect(await resolveMemberDisplayName(ghost)).toBe('Player');
  });
});

describe('getPartyForMember', () => {
  it('возвращает членство только участнику партии', async () => {
    const created = await createParty({
      name: 'Стол',
      systemId: SYSTEM_ID,
      ownerUid,
      ownerDisplayName: 'Master',
      nowMs: NOW,
    });
    const withPlayer = (await updateParty(
      created.id,
      (party) => ({
        ...party,
        members: [
          ...party.members,
          {
            id: newMemberId(),
            uid: playerUid,
            role: 'player',
            displayName: 'Player',
            joinedAt: NOW_ISO,
          },
        ],
      }),
      { nowMs: NOW },
    ))!;

    const owner = await getPartyForMember(created.id, ownerUid);
    expect(owner?.member.role).toBe('gm');
    expect(owner?.party.rev).toBe(withPlayer.rev);
    expect((await getPartyForMember(created.id, playerUid))?.member.role).toBe(
      'player',
    );
    expect(await getPartyForMember(created.id, newUid())).toBeNull();
    expect(await getPartyForMember('p_0000000000', ownerUid)).toBeNull();
  });
});
