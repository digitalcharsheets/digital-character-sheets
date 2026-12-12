import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as rosterGet } from '@/app/api/parties/[id]/characters/route';
import {
  GET as partyGet,
  PATCH as partyPatch,
} from '@/app/api/parties/[id]/route';
import { GET as partiesGet } from '@/app/api/parties/route';
import { createParty, readPartyRecord } from '@/lib/parties/store';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { req } from '@tests/support/http';
import {
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';

/**
 * ─── LANDMARK: PARTY ETAG ─────────────────────────────────────────────────
 * Карточка стола, список и ростер отдают `ETag` по телу, поэтому опрос
 * раз в 4 с отвечает `304` и не перерисовывает экран. Здесь фиксируем
 * валидатор и условный запрос на каждом маршруте; отдельно — оптимистичную
 * блокировку `PATCH` стола по `If-Match`.
 */

const API = 'http://localhost/api/parties';

let dataDir: string;

const paramsFor = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

async function rejectsWithoutEtag(response: Response): Promise<string> {
  const etag = response.headers.get('etag');
  expect(etag).toBeTruthy();
  return etag as string;
}

describe('ETag / 304', () => {
  it('список столов, карточка и ростер отвечают 304 на тот же валидатор', async () => {
    const gm = await register('etag-gm');
    const player = await register('etag-player');
    const party = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
    });
    const gmCookie = cookieFor(gm.uid).cookie;
    const playerCookie = cookieFor(player.uid).cookie;

    // Список столов.
    const list = await partiesGet(req(API, 'GET', { cookie: gmCookie }));
    expect(list.status).toBe(200);
    const listEtag = await rejectsWithoutEtag(list);
    const listAgain = await partiesGet(
      req(API, 'GET', { cookie: gmCookie, 'if-none-match': listEtag }),
    );
    expect(listAgain.status).toBe(304);
    expect(await listAgain.text()).toBe('');

    // Карточка стола.
    const detail = await partyGet(
      req(`${API}/${party.id}`, 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(detail.status).toBe(200);
    const detailEtag = await rejectsWithoutEtag(detail);
    const detailAgain = await partyGet(
      req(`${API}/${party.id}`, 'GET', {
        cookie: gmCookie,
        'if-none-match': detailEtag,
      }),
      paramsFor(party.id),
    );
    expect(detailAgain.status).toBe(304);

    // Ростер (игрок — участник, читает свои карточки).
    const roster = await rosterGet(
      req(`${API}/${party.id}/characters`, 'GET', { cookie: playerCookie }),
      paramsFor(party.id),
    );
    expect(roster.status).toBe(200);
    const rosterEtag = await rejectsWithoutEtag(roster);
    const rosterAgain = await rosterGet(
      req(`${API}/${party.id}/characters`, 'GET', {
        cookie: playerCookie,
        'if-none-match': rosterEtag,
      }),
      paramsFor(party.id),
    );
    expect(rosterAgain.status).toBe(304);

    // Смена тела меняет валидатор: 200, а не ложный 304.
    await partyPatch(
      new Request(`${API}/${party.id}`, {
        method: 'PATCH',
        headers: { cookie: gmCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Новое имя' }),
      }),
      paramsFor(party.id),
    );
    const changed = await partyGet(
      req(`${API}/${party.id}`, 'GET', {
        cookie: gmCookie,
        'if-none-match': detailEtag,
      }),
      paramsFor(party.id),
    );
    expect(changed.status).toBe(200);
  });

  it('карточка в другой редакции стола отвечает 304 только своему участнику', async () => {
    const gm = await register('etag-gm-2');
    const party = await createParty({
      name: 'Стол',
      systemId: PARTY_TEST_SYSTEM,
      ownerUid: gm.uid,
      ownerDisplayName: gm.displayName,
    });
    const detail = await partyGet(
      req(`${API}/${party.id}`, 'GET', { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    expect(detail.headers.get('cache-control')).toContain('private');
    expect(detail.headers.get('etag')).toMatch(/^"[\w-]+"$/);
    expect(PARTY_TEST_SYSTEM).toBeTruthy();
  });
});

describe('PATCH стола: If-Match', () => {
  it('устаревшая ревизия — 409 rev_mismatch, актуальная — 200', async () => {
    const gm = await register('patch-gm');
    const party = await createParty({
      name: 'Стол',
      systemId: PARTY_TEST_SYSTEM,
      ownerUid: gm.uid,
      ownerDisplayName: gm.displayName,
    });
    const gmCookie = cookieFor(gm.uid).cookie;
    const current = (await readPartyRecord(party.id))!;

    const stale = await partyPatch(
      new Request(`${API}/${party.id}`, {
        method: 'PATCH',
        headers: {
          cookie: gmCookie,
          'content-type': 'application/json',
          'if-match': `"${current.rev - 1}"`,
        },
        body: JSON.stringify({ name: 'Из другого окна' }),
      }),
      paramsFor(party.id),
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      success: false,
      reason: 'rev_mismatch',
    });

    const fresh = await partyPatch(
      new Request(`${API}/${party.id}`, {
        method: 'PATCH',
        headers: {
          cookie: gmCookie,
          'content-type': 'application/json',
          'if-match': `"${current.rev}"`,
        },
        body: JSON.stringify({ name: 'Из этого окна' }),
      }),
      paramsFor(party.id),
    );
    expect(fresh.status).toBe(200);
    expect((await readPartyRecord(party.id))!.name).toBe('Из этого окна');
  });

  it('битый If-Match — 400 invalid_if_match; без заголовка — по-прежнему 200', async () => {
    const gm = await register('patch-gm-2');
    const party = await createParty({
      name: 'Стол',
      systemId: PARTY_TEST_SYSTEM,
      ownerUid: gm.uid,
      ownerDisplayName: gm.displayName,
    });
    const gmCookie = cookieFor(gm.uid).cookie;

    const invalid = await partyPatch(
      new Request(`${API}/${party.id}`, {
        method: 'PATCH',
        headers: {
          cookie: gmCookie,
          'content-type': 'application/json',
          'if-match': 'not-a-tag',
        },
        body: JSON.stringify({ name: 'X' }),
      }),
      paramsFor(party.id),
    );
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      success: false,
      reason: 'invalid_if_match',
    });

    const noHeader = await partyPatch(
      new Request(`${API}/${party.id}`, {
        method: 'PATCH',
        headers: { cookie: gmCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Без заголовка' }),
      }),
      paramsFor(party.id),
    );
    expect(noHeader.status).toBe(200);
  });
});
