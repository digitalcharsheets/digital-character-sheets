import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PUT as grantsPut } from '@/app/api/parties/[id]/grants/route';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { saveCharacterToServer } from '@/lib/server-storage';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { jsonRequest } from '@tests/support/http';
import {
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';

const API = 'http://localhost/api/parties';
/** Первый установленный плагин: тест не выбирает конкретную редакцию. */
const SYSTEM = PARTY_TEST_SYSTEM;

let dataDir: string;

function grantsUrl(id: string): string {
  return `${API}/${id}/grants`;
}

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function seed() {
  const gm = await register('grants-gm');
  const player = await register('grants-player');
  const party: PartyRecordV1 = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: player.uid,
  });
  await saveCharacterToServer(
    player.uid,
    makeCharacter(SYSTEM, { id: 'char-a', name: 'A' }),
  );
  return { gm, player, party };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('PUT /api/parties/[id]/grants', () => {
  it('требует If-Match и сообщает конфликт с текущим grantsRev', async () => {
    const { player, party } = await seed();
    const url = grantsUrl(party.id);
    const cookie = cookieFor(player.uid).cookie;

    const missing = await grantsPut(
      jsonRequest(url, 'PUT', { grants: [] }, { cookie }),
      paramsFor(party.id),
    );
    expect(missing.status).toBe(428);
    expect(await missing.json()).toMatchObject({
      reason: 'if_match_required',
    });

    const stale = await grantsPut(
      jsonRequest(
        url,
        'PUT',
        { grants: [{ characterId: 'char-a' }] },
        { cookie, 'if-match': '"9"' },
      ),
      paramsFor(party.id),
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      reason: 'grants_conflict',
      grantsRev: party.grantsRev,
    });

    const malformed = await grantsPut(
      jsonRequest(url, 'PUT', { grants: [] }, { cookie, 'if-match': 'abc' }),
      paramsFor(party.id),
    );
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({
      reason: 'invalid_if_match',
    });
  });

  it('заменяет гранты, сохраняет активного и принимает *', async () => {
    const { player, party } = await seed();
    const url = grantsUrl(party.id);
    const cookie = cookieFor(player.uid).cookie;

    const created = await grantsPut(
      jsonRequest(
        url,
        'PUT',
        {
          grants: [{ characterId: 'char-a', permissions: { notes: false } }],
        },
        { cookie, 'if-match': `"${party.grantsRev}"` },
      ),
      paramsFor(party.id),
    );
    expect(created.status).toBe(200);
    const createdBody = await created.json();
    expect(createdBody.grantsRev).toBe(party.grantsRev + 1);
    expect(createdBody.grants).toHaveLength(1);
    expect(createdBody.grants[0]).toMatchObject({
      characterId: 'char-a',
      active: true,
      kind: 'pc',
      mode: 'sheet',
      visibleToPlayers: false,
    });
    expect(createdBody.grants[0].permissions.notes).toBe(false);

    const cleared = await grantsPut(
      jsonRequest(url, 'PUT', { grants: [] }, { cookie, 'if-match': '*' }),
      paramsFor(party.id),
    );
    expect(cleared.status).toBe(200);
    const clearedBody = await cleared.json();
    expect(clearedBody.grants).toEqual([]);
    expect(clearedBody.grantsRev).toBe(createdBody.grantsRev + 1);
  });

  it('не даёт выдать чужой лист и не пускает GM', async () => {
    const { gm, player, party } = await seed();
    await saveCharacterToServer(
      gm.uid,
      makeCharacter(SYSTEM, { id: 'gm-char', name: 'GM sheet' }),
    );
    const url = grantsUrl(party.id);

    const foreign = await grantsPut(
      jsonRequest(
        url,
        'PUT',
        { grants: [{ characterId: 'gm-char' }] },
        { cookie: cookieFor(player.uid).cookie, 'if-match': '*' },
      ),
      paramsFor(party.id),
    );
    expect(foreign.status).toBe(403);
    expect(await foreign.json()).toMatchObject({
      reason: 'not_character_owner',
    });

    const gmAttempt = await grantsPut(
      jsonRequest(
        url,
        'PUT',
        { grants: [] },
        { cookie: cookieFor(gm.uid).cookie, 'if-match': '*' },
      ),
      paramsFor(party.id),
    );
    expect(gmAttempt.status).toBe(403);
    expect(await gmAttempt.json()).toMatchObject({
      reason: 'gm_grants_forbidden',
    });
  });
});
