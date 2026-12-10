import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DELETE as inviteDelete } from '@/app/api/parties/[id]/invites/[inviteId]/route';
import {
  GET as invitesGet,
  POST as invitesPost,
} from '@/app/api/parties/[id]/invites/route';
import { POST as joinPost } from '@/app/api/parties/join/route';
import { listNamedInvites } from '@/lib/parties/named-invites';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { readPartyRecord, updateParty } from '@/lib/parties/store';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { jsonRequest, req } from '@tests/support/http';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';

/**
 * Именные приглашения через API: только мастер, только активный стол, код
 * показывается один раз, список без кода, отзыв блокирует вход, а вступление
 * по именному коду помечает приглашение принятым.
 */

const API = 'http://localhost/api/parties';

let dataDir: string;

function invitesUrl(id: string): string {
  return `${API}/${id}/invites`;
}

function inviteUrl(id: string, inviteId: string): string {
  return `${API}/${id}/invites/${inviteId}`;
}

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

function inviteParams(id: string, inviteId: string) {
  return { params: Promise.resolve({ id, inviteId }) };
}

async function seed() {
  const gm = await register('named-gm');
  const player = await register('named-player');
  const party: PartyRecordV1 = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: player.uid,
  });
  return { gm, player, party, gmCookie: cookieFor(gm.uid).cookie };
}

async function createInvite(partyId: string, cookie: string, label = 'Аня') {
  return invitesPost(
    jsonRequest(invitesUrl(partyId), 'POST', { label }, { cookie }),
    paramsFor(partyId),
  );
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('POST /api/parties/[id]/invites', () => {
  it('выпускает код только мастеру', async () => {
    const { gm, player, party } = await seed();
    const denied = await createInvite(party.id, cookieFor(player.uid).cookie);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'gm_required' });

    const created = await createInvite(party.id, cookieFor(gm.uid).cookie);
    expect(created.status).toBe(201);
    const body = await created.json();
    expect(body.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(body.invite).toMatchObject({ label: 'Аня', status: 'pending' });
    expect(JSON.stringify(body)).not.toContain('codeHash');
  });

  it('требует метку и не приглашает в архив', async () => {
    const { gm, party } = await seed();
    const cookie = cookieFor(gm.uid).cookie;

    const empty = await invitesPost(
      jsonRequest(invitesUrl(party.id), 'POST', {}, { cookie }),
      paramsFor(party.id),
    );
    expect(empty.status).toBe(400);

    await updateParty(party.id, (record) => ({
      ...record,
      archivedAt: new Date().toISOString(),
      archivedBy: record.ownerUid,
    }));
    const archived = await createInvite(party.id, cookie);
    expect(archived.status).toBe(403);
    expect(await archived.json()).toMatchObject({ reason: 'party_archived' });
  });
});

describe('GET /api/parties/[id]/invites', () => {
  it('отдаёт статусы без кода и хэша', async () => {
    const { gm, player, party } = await seed();
    const created = await createInvite(party.id, cookieFor(gm.uid).cookie);
    expect(created.status).toBe(201);
    const createdBody = await created.json();

    const denied = await invitesGet(
      req(invitesUrl(party.id), 'GET', cookieFor(player.uid)),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);

    const listed = await invitesGet(
      req(invitesUrl(party.id), 'GET', cookieFor(gm.uid)),
      paramsFor(party.id),
    );
    expect(listed.status).toBe(200);
    const body = await listed.json();
    expect(body.invites).toHaveLength(1);
    expect(body.invites[0]).toMatchObject({ status: 'pending', uses: 0 });
    expect(JSON.stringify(body)).not.toContain(createdBody.code);
    expect(JSON.stringify(body)).not.toContain('codeHash');
  });
});

describe('DELETE /api/parties/[id]/invites/[inviteId]', () => {
  it('отзывает код; вход по нему становится 404', async () => {
    const { gm, player, party } = await seed();
    const created = await createInvite(party.id, cookieFor(gm.uid).cookie);
    const body = await created.json();

    const denied = await inviteDelete(
      req(inviteUrl(party.id, body.invite.id), 'DELETE', cookieFor(player.uid)),
      inviteParams(party.id, body.invite.id),
    );
    expect(denied.status).toBe(403);

    const revoked = await inviteDelete(
      req(inviteUrl(party.id, body.invite.id), 'DELETE', cookieFor(gm.uid)),
      inviteParams(party.id, body.invite.id),
    );
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toMatchObject({ revoked: true });

    expect(await listNamedInvites(party.id)).toMatchObject([
      { status: 'revoked' },
    ]);

    const join = await joinPost(
      jsonRequest(
        `${API}/join`,
        'POST',
        { code: body.code },
        { cookie: cookieFor(player.uid).cookie },
      ),
    );
    expect(join.status).toBe(404);
  });

  it('вступление по именному коду добавляет участника и помечает accepted', async () => {
    const { gm, party } = await seed();
    const created = await createInvite(party.id, cookieFor(gm.uid).cookie);
    const body = await created.json();

    const newcomer = await register('named-newcomer');
    const join = await joinPost(
      jsonRequest(
        `${API}/join`,
        'POST',
        { code: body.code },
        { cookie: cookieFor(newcomer.uid).cookie },
      ),
    );
    expect(join.status).toBe(200);

    const record = await readPartyRecord(party.id);
    expect(record!.members.some((member) => member.uid === newcomer.uid)).toBe(
      true,
    );
    expect(await listNamedInvites(party.id)).toMatchObject([
      { status: 'accepted', uses: 1 },
    ]);
  });
});
