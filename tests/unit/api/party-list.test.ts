import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  GET as journalGet,
  POST as journalPost,
} from '@/app/api/parties/[id]/journal/route';
import { GET as partyGet } from '@/app/api/parties/[id]/route';
import { GET as partiesGet } from '@/app/api/parties/route';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { json, req } from '@tests/support/http';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';

const API = 'http://localhost/api/parties';

let dataDir: string;

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

/**
 * `lastSessionAt` — витрина списка столов. Дату нельзя выводить из
 * `updatedAt`: переименование стола двигает ревизию, но не значит, что
 * играли; журнал, наоборот, партию не трогает.
 */
describe('lastSessionAt в списке столов', () => {
  it('равен null без сессий и обновляется по самой поздней дате', async () => {
    const gm = await register('list-gm');
    const player = await register('list-player');
    const party = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
    });
    const gmCookie = cookieFor(gm.uid).cookie;

    const empty = await partiesGet(req(API, 'GET', { cookie: gmCookie }));
    expect(empty.status).toBe(200);
    const emptyBody = await empty.json();
    expect(emptyBody.parties).toHaveLength(1);
    expect(emptyBody.parties[0]).toMatchObject({
      id: party.id,
      lastSessionAt: null,
    });

    for (const [title, date] of [
      ['Сессия 1', '2025-05-01'],
      ['Сессия 2', '2025-06-10'],
      ['Сессия 0', '2025-04-20'],
    ] as const) {
      const created = await journalPost(
        json({ title, date, recap: '', attendance: [] }, { cookie: gmCookie }),
        paramsFor(party.id),
      );
      expect(created.status).toBe(201);
    }

    const list = await partiesGet(req(API, 'GET', { cookie: gmCookie }));
    const listBody = await list.json();
    expect(listBody.parties[0].lastSessionAt).toBe('2025-06-10');

    const detail = await partyGet(
      req(`${API}/${party.id}`, 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    const detailBody = await detail.json();
    expect(detailBody.party.lastSessionAt).toBe('2025-06-10');
  });

  it('игрок видит дату своего стола, uid не уходит', async () => {
    const gm = await register('list-gm-2');
    const player = await register('list-player-2');
    const party = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
    });
    const gmCookie = cookieFor(gm.uid).cookie;
    const playerCookie = cookieFor(player.uid).cookie;

    const created = await journalPost(
      json(
        {
          title: 'Пролог',
          date: '2025-07-01',
          recap: 'Начало',
          attendance: [],
        },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(created.status).toBe(201);

    const list = await partiesGet(req(API, 'GET', { cookie: playerCookie }));
    const text = await list.text();
    expect(text).not.toContain(gm.uid);
    expect(JSON.parse(text).parties[0]).toMatchObject({
      id: party.id,
      role: 'player',
      lastSessionAt: '2025-07-01',
    });

    // Журнал игроку без gmNotes, но дата сессии — общая.
    const journal = await journalGet(
      req(`${API}/${party.id}/journal`, 'GET', { cookie: playerCookie }),
      paramsFor(party.id),
    );
    expect(journal.status).toBe(200);
    const journalBody = await journal.json();
    expect(journalBody.sessions[0].date).toBe('2025-07-01');
    expect(journalBody.sessions[0]).not.toHaveProperty('gmNotes');
  });
});
