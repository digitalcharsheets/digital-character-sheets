import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getGameModule } from '@/games/registry';
import { saveCharacterToServer } from '@/lib/characters';
import {
  buildPartyRoster,
  createParty,
  readPartyRecord,
  replaceMemberGrants,
  updateParty,
  type PartyRecordV1,
} from '@/lib/parties';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';
import { getCharactersDir, getUserFile } from '@/lib/storage';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import { register } from '@tests/support/character-flows';
import { createPartyWithDisplayGrants } from '@tests/support/party-display-grants';
import {
  addPartyPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';

/**
 * Кэш витрин/карточек стола: повторный и межстоловый запрос не вызывает
 * plugin `partySummary` снова; внешняя правка листа/профиля видна на
 * следующем чтении; блокировка и отзыв гранта не берутся из старого кэша;
 * разные зрители/роли получают свои ответы.
 */
const SYSTEM = PARTY_TEST_SYSTEM;
let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  vi.restoreAllMocks();
  removeDir(dataDir);
});

async function seedParty(prefix: string, gmUid: string, playerUid: string) {
  const party = await createParty({
    name: `Стол ${prefix}`,
    systemId: SYSTEM,
    ownerUid: gmUid,
    ownerDisplayName: `GM ${prefix}`,
  });
  return addPartyPlayer(party.id, playerUid, `Player ${prefix}`);
}

async function grantSheet(
  partyId: string,
  playerUid: string,
  sheetId: string,
): Promise<PartyRecordV1> {
  const current = (await readPartyRecord(partyId))!;
  const result = await replaceMemberGrants({
    partyId,
    actorUid: playerUid,
    grants: [
      { characterId: sheetId, permissions: { ...DEFAULT_SHARE_PERMISSIONS } },
    ],
    expectedGrantsRev: current.grantsRev,
  });
  expect(result.ok).toBe(true);
  return (await readPartyRecord(partyId))!;
}

function viewer(party: PartyRecordV1, uid: string) {
  return party.members.find((member) => member.uid === uid)!;
}

describe('кэш сводок и карточек стола', () => {
  it('повторный запрос и второй стол переиспользуют partySummary', async () => {
    const gm = await register('cache-gm');
    const player = await register('cache-player');
    await saveCharacterToServer(
      player.uid,
      makeCharacter(SYSTEM, { id: 'sheet-shared', name: 'Герой' }),
    );
    const first = await seedParty('one', gm.uid, player.uid);
    const firstParty = await grantSheet(first.id, player.uid, 'sheet-shared');
    const gameModule = getGameModule(SYSTEM)!;
    const summarySpy = vi.spyOn(gameModule, 'partySummary');

    const warmed = await buildPartyRoster(
      firstParty,
      viewer(firstParty, player.uid),
      player.uid,
    );
    expect(warmed.characters[0]?.summary).toBeTruthy();
    expect(summarySpy).toHaveBeenCalledTimes(1);

    await buildPartyRoster(
      firstParty,
      viewer(firstParty, player.uid),
      player.uid,
    );
    expect(summarySpy).toHaveBeenCalledTimes(1);

    const second = await seedParty('two', gm.uid, player.uid);
    const secondParty = await grantSheet(second.id, player.uid, 'sheet-shared');
    const fromSecond = await buildPartyRoster(
      secondParty,
      viewer(secondParty, player.uid),
      player.uid,
    );
    expect(fromSecond.characters[0]?.summary).toBeTruthy();
    expect(summarySpy).toHaveBeenCalledTimes(1);
  });

  it('внешняя правка листа и профиля видна на следующем чтении', async () => {
    const gm = await register('cache-ext-gm');
    const player = await register('cache-ext-player');
    await saveCharacterToServer(
      player.uid,
      makeCharacter(SYSTEM, { id: 'sheet-ext', name: 'Старый герой' }),
    );
    const party = await seedParty('ext', gm.uid, player.uid);
    const current = await grantSheet(party.id, player.uid, 'sheet-ext');
    const summarySpy = vi.spyOn(getGameModule(SYSTEM)!, 'partySummary');
    const before = await buildPartyRoster(
      current,
      viewer(current, player.uid),
      player.uid,
    );
    expect(before.characters[0]?.characterName).toBe('Старый герой');
    expect(summarySpy).toHaveBeenCalledTimes(1);

    const sheetFile = path.join(getCharactersDir(player.uid), 'sheet-ext.json');
    const sheet = JSON.parse(await fs.readFile(sheetFile, 'utf8')) as Record<
      string,
      any
    >;
    sheet.name = 'Новый герой';
    await fs.writeFile(sheetFile, JSON.stringify(sheet), 'utf8');
    const future = new Date(Date.now() + 5_000);
    await fs.utimes(sheetFile, future, future);

    const userFile = getUserFile(player.uid);
    const profile = JSON.parse(await fs.readFile(userFile, 'utf8')) as Record<
      string,
      any
    >;
    profile.displayName = 'Новое имя';
    await fs.writeFile(userFile, JSON.stringify(profile), 'utf8');
    await fs.utimes(userFile, future, future);

    const afterParty = (await readPartyRecord(party.id))!;
    const after = await buildPartyRoster(
      afterParty,
      viewer(afterParty, player.uid),
      player.uid,
    );
    expect(after.characters[0]?.characterName).toBe('Новый герой');
    expect(summarySpy).toHaveBeenCalledTimes(2);
    const playerMember = after.members.find(
      (member) => member.id === viewer(afterParty, player.uid).id,
    );
    expect(playerMember?.displayName).toBe('Новое имя');
  });

  it('блокировка владельца и отзыв гранта не берутся из старого кэша', async () => {
    const gm = await register('cache-block-gm');
    const player = await register('cache-block-player');
    await saveCharacterToServer(
      player.uid,
      makeCharacter(SYSTEM, { id: 'sheet-block', name: 'Герой' }),
    );
    const party = await seedParty('block', gm.uid, player.uid);
    const current = await grantSheet(party.id, player.uid, 'sheet-block');
    const gmView = await buildPartyRoster(
      current,
      viewer(current, gm.uid),
      gm.uid,
    );
    expect(gmView.characters[0]).toMatchObject({ available: true });

    const userFile = getUserFile(player.uid);
    const profile = JSON.parse(await fs.readFile(userFile, 'utf8')) as Record<
      string,
      any
    >;
    profile.isBlocked = true;
    await fs.writeFile(userFile, JSON.stringify(profile), 'utf8');
    const future = new Date(Date.now() + 5_000);
    await fs.utimes(userFile, future, future);

    const blockedParty = (await readPartyRecord(party.id))!;
    const blocked = await buildPartyRoster(
      blockedParty,
      viewer(blockedParty, gm.uid),
      gm.uid,
    );
    expect(blocked.characters[0]).toMatchObject({ available: false });
    expect(blocked.characters[0]?.summary).toBeUndefined();

    const revoked = await updateParty(party.id, (record) => ({
      ...record,
      grants: [],
      grantsRev: record.grantsRev + 1,
    }));
    const after = await buildPartyRoster(
      revoked!,
      viewer(revoked!, gm.uid),
      gm.uid,
    );
    expect(after.characters).toEqual([]);
  });

  it('роль и зритель применяются на каждый запрос, а не берутся из карточки', async () => {
    const { gm, playerA, party } =
      await createPartyWithDisplayGrants('cache-role');
    const gmView = await buildPartyRoster(party, viewer(party, gm.uid), gm.uid);
    const playerView = await buildPartyRoster(
      party,
      viewer(party, playerA.uid),
      playerA.uid,
    );
    expect(gmView.characters).toHaveLength(4);
    expect(
      playerView.characters.map((entry) => entry.characterId).sort(),
    ).toEqual(['char-a', 'char-gm']);
    expect(
      playerView.characters.some(
        (entry) => entry.characterId === 'char-secret',
      ),
    ).toBe(false);
  });
});
