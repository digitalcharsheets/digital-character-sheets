import fs from 'fs';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DELETE as partyDelete,
  GET as partyGet,
  PATCH as partyPatch,
} from '@/app/api/parties/[id]/route';
import {
  GET as partiesGet,
  POST as partiesPost,
} from '@/app/api/parties/route';
import { getDataDir } from '@/lib/data-dir';
import { createParty, readPartyRecord, updateParty } from '@/lib/parties/store';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { json, jsonRequest, req } from '@tests/support/http';
import {
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';

const API = 'http://localhost/api/parties';
const NOW_ISO = new Date('2026-05-12T18:00:00.000Z').toISOString();

let dataDir: string;

function partyUrl(id: string, suffix = ''): string {
  return `${API}/${id}${suffix}`;
}

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('POST /api/parties', () => {
  it('создаёт стол, отдаёт роль gm и код приглашения один раз', async () => {
    const gm = await register('crud-gm-1');
    const cookie = cookieFor(gm.uid).cookie;
    const response = await partiesPost(
      json(
        {
          name: '  Стол  ',
          description: 'Нижний улей',
          systemId: PARTY_TEST_SYSTEM,
        },
        { cookie },
      ),
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({
      success: true,
      party: {
        name: 'Стол',
        description: 'Нижний улей',
        systemId: PARTY_TEST_SYSTEM,
        role: 'gm',
        memberCount: 1,
      },
    });
    expect(body.invite.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(JSON.stringify(body)).not.toContain(gm.uid);

    const list = await partiesGet(req(API, 'GET', { cookie }));
    expect(list.status).toBe(200);
    const listed = await list.json();
    expect(listed.parties.map((item: { id: string }) => item.id)).toEqual([
      body.party.id,
    ]);
  });

  it('не создаёт стол для неизвестной редакции', async () => {
    const gm = await register('crud-gm-2');
    const response = await partiesPost(
      json(
        { name: 'Стол', systemId: 'nope' },
        { cookie: cookieFor(gm.uid).cookie },
      ),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ reason: 'unknown_system' });
  });

  it('игрок видит только свои столы', async () => {
    const gm = await register('crud-gm-3');
    const player = await register('crud-player-3');
    await createPartyWithPlayer({ ownerUid: gm.uid, playerUid: player.uid });

    const gmList = await partiesGet(
      req(API, 'GET', { cookie: cookieFor(gm.uid).cookie }),
    );
    expect((await gmList.json()).parties).toHaveLength(1);

    const playerList = await partiesGet(
      req(API, 'GET', { cookie: cookieFor(player.uid).cookie }),
    );
    const playerBody = await playerList.json();
    expect(playerBody.parties).toHaveLength(1);
    expect(playerBody.parties[0].role).toBe('player');
  });
});

describe('GET/PATCH /api/parties/[id]', () => {
  it('отдаёт детали по матрице и не пускает игрока в правку', async () => {
    const gm = await register('crud-gm-4');
    const player = await register('crud-player-4');
    const party = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
    });
    const gmCookie = cookieFor(gm.uid).cookie;
    const playerCookie = cookieFor(player.uid).cookie;

    const detail = await partyGet(
      req(partyUrl(party.id), 'GET', { cookie: playerCookie }),
      paramsFor(party.id),
    );
    expect(detail.status).toBe(200);
    const body = await detail.json();
    expect(body.party.role).toBe('player');
    expect(body.members).toHaveLength(2);
    expect(body.grants).toEqual([]);
    const raw = JSON.stringify(body);
    expect(raw).not.toContain(gm.uid);
    expect(raw).not.toContain(player.uid);

    const denied = await partyPatch(
      jsonRequest(
        partyUrl(party.id),
        'PATCH',
        { name: 'Чужое' },
        {
          cookie: playerCookie,
        },
      ),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'gm_required' });

    const renamed = await partyPatch(
      jsonRequest(
        partyUrl(party.id),
        'PATCH',
        { name: 'Новое имя' },
        {
          cookie: gmCookie,
        },
      ),
      paramsFor(party.id),
    );
    expect(renamed.status).toBe(200);
    expect((await renamed.json()).party.name).toBe('Новое имя');

    const mismatch = await partyPatch(
      jsonRequest(
        partyUrl(party.id),
        'PATCH',
        {
          systemId: 'test-other-edition',
        },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(mismatch.status).toBe(400);
    expect(await mismatch.json()).toMatchObject({ reason: 'system_immutable' });

    const empty = await partyPatch(
      jsonRequest(partyUrl(party.id), 'PATCH', {}, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(empty.status).toBe(400);
    expect(await empty.json()).toMatchObject({ reason: 'invalid_payload' });
  });

  it('не даёт править архивный стол', async () => {
    const gm = await register('crud-gm-5');
    const party = await createParty({
      name: 'Стол',
      systemId: PARTY_TEST_SYSTEM,
      ownerUid: gm.uid,
      ownerDisplayName: gm.displayName,
    });
    await updateParty(party.id, (current) => ({
      ...current,
      archivedAt: NOW_ISO,
      archivedBy: gm.uid,
    }));

    const response = await partyPatch(
      jsonRequest(
        partyUrl(party.id),
        'PATCH',
        { name: 'x' },
        {
          cookie: cookieFor(gm.uid).cookie,
        },
      ),
      paramsFor(party.id),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: 'party_archived' });
  });
});

describe('DELETE /api/parties/[id]', () => {
  it('уводит стол в корзину только владельцу', async () => {
    const gm = await register('crud-gm-6');
    const player = await register('crud-player-6');
    const party = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
    });

    const denied = await partyDelete(
      req(partyUrl(party.id), 'DELETE', {
        cookie: cookieFor(player.uid).cookie,
      }),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);

    const deleted = await partyDelete(
      req(partyUrl(party.id), 'DELETE', { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toMatchObject({
      success: true,
      restoreDays: 14,
    });
    expect(await readPartyRecord(party.id)).toBeNull();
    expect(fs.existsSync(path.join(getDataDir(), '.trash', 'parties'))).toBe(
      true,
    );

    const gone = await partyGet(
      req(partyUrl(party.id), 'GET', { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    expect(gone.status).toBe(404);
  });
});
