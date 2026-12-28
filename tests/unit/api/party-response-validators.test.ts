import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as rosterGet } from '@/app/api/parties/[id]/characters/route';
import { POST as journalPost } from '@/app/api/parties/[id]/journal/route';
import { GET as partyGet } from '@/app/api/parties/[id]/route';
import { GET as partiesGet } from '@/app/api/parties/route';
import { readPartyRecord, updateParty } from '@/lib/parties';
import {
  clearReadCache,
  getCharactersDir,
  getPartyFile,
  getPartyJournalFile,
  getUserFile,
} from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor } from '@tests/support/character-flows';
import { json, req } from '@tests/support/http';
import { createPartyWithDisplayGrants } from '@tests/support/party-display-grants';
import { paramsFor, PARTY_API, partyUrl } from '@tests/support/party-http';

/**
 * Ранние валидаторы карточки, ростера и списка столов: совпавший ETag
 * отвечает 304 до чтения профилей/листов/журнала; внешняя правка даёт новое
 * тело и новый ETag; снятие доступа не прячется за старым кэшем.
 */
let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  clearReadCache();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearReadCache();
  removeDir(dataDir);
});

async function setup() {
  const created = await createPartyWithDisplayGrants('resp-etag');
  const gmCookie = cookieFor(created.gm.uid).cookie;
  await journalPost(
    json(
      {
        title: 'Сессия',
        date: '2026-06-01',
        recap: 'Кратко',
        attendance: [],
      },
      { cookie: gmCookie },
    ),
    paramsFor(created.party.id),
  );
  return { ...created, gmCookie };
}

function touched(
  readSpy: { mock: { calls: ReadonlyArray<ReadonlyArray<unknown>> } },
  files: Set<string>,
): string[] {
  return readSpy.mock.calls
    .map((call) => String(call[0]))
    .filter((file) => files.has(file));
}

describe('ранние 304 карточки и списка столов', () => {
  it('карточка и список не читают профили/журнал на 304', async () => {
    const { playerA, playerB, party, gmCookie } = await setup();
    const detail = await partyGet(
      req(partyUrl(party.id), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(detail.status).toBe(200);
    const detailEtag = detail.headers.get('etag')!;
    const list = await partiesGet(req(PARTY_API, 'GET', { cookie: gmCookie }));
    expect(list.status).toBe(200);
    const listEtag = list.headers.get('etag')!;

    const userFiles = new Set([
      getUserFile(playerA.uid),
      getUserFile(playerB.uid),
    ]);
    const journalFile = getPartyJournalFile(party.id)!;

    clearReadCache();
    const readSpy = vi.spyOn(fs, 'readFile');
    const detail304 = await partyGet(
      req(partyUrl(party.id), 'GET', {
        cookie: gmCookie,
        'if-none-match': detailEtag,
      }),
      paramsFor(party.id),
    );
    expect(detail304.status).toBe(304);
    expect(touched(readSpy, userFiles)).toHaveLength(0);
    expect(touched(readSpy, new Set([journalFile]))).toHaveLength(0);
    readSpy.mockRestore();

    clearReadCache();
    const listReadSpy = vi.spyOn(fs, 'readFile');
    const list304 = await partiesGet(
      req(PARTY_API, 'GET', { cookie: gmCookie, 'if-none-match': listEtag }),
    );
    expect(list304.status).toBe(304);
    expect(touched(listReadSpy, new Set([journalFile]))).toHaveLength(0);
    listReadSpy.mockRestore();

    // Внешняя правка party.json меняет и карточку, и список.
    const partyFile = getPartyFile(party.id)!;
    const stored = JSON.parse(await fs.readFile(partyFile, 'utf8')) as Record<
      string,
      unknown
    >;
    stored.name = 'Внешнее имя';
    await fs.writeFile(partyFile, JSON.stringify(stored), 'utf8');
    const future = new Date(Date.now() + 5_000);
    await fs.utimes(partyFile, future, future);

    const changed = await partyGet(
      req(partyUrl(party.id), 'GET', {
        cookie: gmCookie,
        'if-none-match': detailEtag,
      }),
      paramsFor(party.id),
    );
    expect(changed.status).toBe(200);
    expect(changed.headers.get('etag')).not.toBe(detailEtag);
    expect((await changed.json()).party.name).toBe('Внешнее имя');
    const listChanged = await partiesGet(
      req(PARTY_API, 'GET', { cookie: gmCookie, 'if-none-match': listEtag }),
    );
    expect(listChanged.status).toBe(200);
    expect(listChanged.headers.get('etag')).not.toBe(listEtag);
  });
});

describe('ранний 304 ростера', () => {
  it('не читает листы и профили, а внешняя правка листа даёт новый ETag', async () => {
    const { gm, playerA, playerB, party, gmCookie } = await setup();
    const first = await rosterGet(
      req(partyUrl(party.id, '/characters'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag')!;
    const body = (await first.json()) as {
      characters: Array<{ characterId: string; characterName: string }>;
    };
    expect(body.characters).toHaveLength(4);

    const characterFiles = new Set([
      path.join(getCharactersDir(playerA.uid), 'char-a.json'),
      path.join(getCharactersDir(playerB.uid), 'char-b.json'),
      path.join(getCharactersDir(gm.uid), 'char-gm.json'),
      path.join(getCharactersDir(gm.uid), 'char-secret.json'),
    ]);
    const userFiles = new Set([getUserFile(playerA.uid)]);

    clearReadCache();
    const readSpy = vi.spyOn(fs, 'readFile');
    const second = await rosterGet(
      req(partyUrl(party.id, '/characters'), 'GET', {
        cookie: gmCookie,
        'if-none-match': etag,
      }),
      paramsFor(party.id),
    );
    expect(second.status).toBe(304);
    expect(touched(readSpy, characterFiles)).toHaveLength(0);
    expect(touched(readSpy, userFiles)).toHaveLength(0);
    readSpy.mockRestore();

    const sheetFile = path.join(getCharactersDir(playerA.uid), 'char-a.json');
    const sheet = JSON.parse(await fs.readFile(sheetFile, 'utf8')) as Record<
      string,
      any
    >;
    sheet.name = 'Изменённый герой';
    await fs.writeFile(sheetFile, JSON.stringify(sheet), 'utf8');
    const future = new Date(Date.now() + 5_000);
    await fs.utimes(sheetFile, future, future);

    const changed = await rosterGet(
      req(partyUrl(party.id, '/characters'), 'GET', {
        cookie: gmCookie,
        'if-none-match': etag,
      }),
      paramsFor(party.id),
    );
    expect(changed.status).toBe(200);
    expect(changed.headers.get('etag')).not.toBe(etag);
    const changedBody = (await changed.json()) as typeof body;
    expect(
      changedBody.characters.find((entry) => entry.characterId === 'char-a')
        ?.characterName,
    ).toBe('Изменённый герой');
  });

  it('удалённый участник получает 404, а не 304 из старого кэша', async () => {
    const { playerA, party } = await setup();
    const playerCookie = cookieFor(playerA.uid).cookie;
    const first = await rosterGet(
      req(partyUrl(party.id, '/characters'), 'GET', { cookie: playerCookie }),
      paramsFor(party.id),
    );
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag')!;
    const record = (await readPartyRecord(party.id))!;
    const memberA = record.members.find(
      (member) => member.uid === playerA.uid,
    )!;

    await updateParty(party.id, (current) => ({
      ...current,
      members: current.members.filter((member) => member.uid !== playerA.uid),
      grants: current.grants.filter((grant) => grant.memberId !== memberA.id),
      grantsRev: current.grantsRev + 1,
    }));

    const denied = await rosterGet(
      req(partyUrl(party.id, '/characters'), 'GET', {
        cookie: playerCookie,
        'if-none-match': etag,
      }),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(404);
    expect(await denied.text()).not.toBe('');
  });
});
