import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DELETE as journalDelete,
  PUT as journalPut,
} from '@/app/api/parties/[id]/journal/[sessionId]/route';
import {
  GET as journalGet,
  POST as journalPost,
} from '@/app/api/parties/[id]/journal/route';
import {
  DELETE as noteDelete,
  PUT as notePut,
} from '@/app/api/parties/[id]/notes/[docId]/route';
import {
  GET as notesGet,
  POST as notesPost,
} from '@/app/api/parties/[id]/notes/route';
import { PUT as sharedPut } from '@/app/api/parties/[id]/shared/[docId]/route';
import {
  GET as sharedGet,
  POST as sharedPost,
} from '@/app/api/parties/[id]/shared/route';
import { readPartyRecord } from '@/lib/parties/store';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { json, jsonRequest, req } from '@tests/support/http';
import {
  addPartyPlayer,
  createPartyWithPlayer,
} from '@tests/support/party-fixtures';

const API = 'http://localhost/api/parties';

let dataDir: string;

function url(id: string, suffix = ''): string {
  return `${API}/${id}${suffix}`;
}

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

function itemParams(id: string, item: string) {
  return { params: Promise.resolve({ id, docId: item, sessionId: item }) };
}

async function setup() {
  const gm = await register('docs-gm');
  const playerA = await register('docs-a');
  const playerB = await register('docs-b');
  const party = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: playerA.uid,
  });
  await addPartyPlayer(party.id, playerB.uid, playerB.displayName);
  const record = (await readPartyRecord(party.id))!;
  const memberA = record.members.find((member) => member.uid === playerA.uid)!;
  const memberB = record.members.find((member) => member.uid === playerB.uid)!;
  return { gm, playerA, playerB, party, memberA, memberB };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('notes мастера', () => {
  it('создаёт, обновляет по If-Match и не отдаёт игроку', async () => {
    const { gm, playerA, party } = await setup();
    const gmCookie = cookieFor(gm.uid).cookie;
    const playerCookie = cookieFor(playerA.uid).cookie;

    const denied = await notesGet(
      req(url(party.id, '/notes'), 'GET', { cookie: playerCookie }),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'gm_required' });

    const created = await notesPost(
      json(
        { title: 'Тайна', body: 'Культ', tag: 'secret' },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.doc).toMatchObject({
      title: 'Тайна',
      kind: 'note',
      tag: 'secret',
      rev: 1,
    });
    const docId = createdBody.doc.id as string;

    const missingMatch = await notePut(
      jsonRequest(
        url(party.id, `/notes/${docId}`),
        'PUT',
        {},
        { cookie: gmCookie },
      ),
      itemParams(party.id, docId),
    );
    expect(missingMatch.status).toBe(428);

    const stale = await notePut(
      jsonRequest(
        url(party.id, `/notes/${docId}`),
        'PUT',
        { body: 'Новое' },
        { cookie: gmCookie, 'if-match': '"9"' },
      ),
      itemParams(party.id, docId),
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      reason: 'rev_mismatch',
      rev: 1,
    });

    const updated = await notePut(
      jsonRequest(
        url(party.id, `/notes/${docId}`),
        'PUT',
        { body: 'Новое' },
        { cookie: gmCookie, 'if-match': '"1"' },
      ),
      itemParams(party.id, docId),
    );
    expect(updated.status).toBe(200);
    expect((await updated.json()).doc).toMatchObject({
      body: 'Новое',
      rev: 2,
    });

    const list = await notesGet(
      req(url(party.id, '/notes'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect((await list.json()).docs).toHaveLength(1);

    const removed = await noteDelete(
      req(url(party.id, `/notes/${docId}`), 'DELETE', { cookie: gmCookie }),
      itemParams(party.id, docId),
    );
    expect(removed.status).toBe(200);
    expect(
      (
        await notesGet(
          req(url(party.id, '/notes'), 'GET', { cookie: gmCookie }),
          paramsFor(party.id),
        ).then((r) => r.json())
      ).docs,
    ).toEqual([]);

    await expect(
      notesPost(
        json({ title: 'x' }, { cookie: playerCookie }),
        paramsFor(party.id),
      ),
    ).resolves.toMatchObject({ status: 403 });
  });
});

describe('общие документы', () => {
  it('фильтрует visibility по memberId', async () => {
    const { gm, playerA, playerB, party, memberB } = await setup();
    const gmCookie = cookieFor(gm.uid).cookie;

    const toAll = await sharedPost(
      json(
        {
          title: 'Раздатка',
          body: 'Для всех',
          kind: 'handout',
          visibility: 'all',
        },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(toAll.status).toBe(201);
    const toAllId = (await toAll.json()).doc.id as string;

    const onlyB = await sharedPost(
      json(
        {
          title: 'Только B',
          body: 'Секрет B',
          kind: 'note',
          visibility: [memberB.id],
        },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(onlyB.status).toBe(201);
    const onlyBId = (await onlyB.json()).doc.id as string;

    const aList = await sharedGet(
      req(url(party.id, '/shared'), 'GET', {
        cookie: cookieFor(playerA.uid).cookie,
      }),
      paramsFor(party.id),
    );
    expect(
      (await aList.json()).docs.map((doc: { id: string }) => doc.id),
    ).toEqual([toAllId]);

    const bList = await sharedGet(
      req(url(party.id, '/shared'), 'GET', {
        cookie: cookieFor(playerB.uid).cookie,
      }),
      paramsFor(party.id),
    );
    expect(
      (await bList.json()).docs.map((doc: { id: string }) => doc.id).sort(),
    ).toEqual([onlyBId, toAllId].sort());

    const changed = await sharedPut(
      jsonRequest(
        url(party.id, `/shared/${onlyBId}`),
        'PUT',
        { visibility: 'all' },
        { cookie: gmCookie, 'if-match': '"1"' },
      ),
      itemParams(party.id, onlyBId),
    );
    expect(changed.status).toBe(200);

    const aAfter = await sharedGet(
      req(url(party.id, '/shared'), 'GET', {
        cookie: cookieFor(playerA.uid).cookie,
      }),
      paramsFor(party.id),
    );
    expect((await aAfter.json()).docs).toHaveLength(2);
  });
});

describe('журнал', () => {
  it('прячет gmNotes от игрока и меняет сессию по If-Match', async () => {
    const { gm, playerA, party, memberA } = await setup();
    const gmCookie = cookieFor(gm.uid).cookie;

    const created = await journalPost(
      json(
        {
          title: 'Сессия 1',
          date: '2026-05-12',
          recap: 'Прошли улей',
          gmNotes: 'Культ следит',
          attendance: [memberA.id],
          xp: 150,
        },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(created.status).toBe(201);
    const sessionId = (await created.json()).session.id as string;

    const playerView = await journalGet(
      req(url(party.id, '/journal'), 'GET', {
        cookie: cookieFor(playerA.uid).cookie,
      }),
      paramsFor(party.id),
    );
    const playerBody = await playerView.json();
    const playerSession = playerBody.sessions[0];
    expect(playerSession).toMatchObject({
      title: 'Сессия 1',
      recap: 'Прошли улей',
      xp: 150,
    });
    expect(playerSession).not.toHaveProperty('gmNotes');
    expect(JSON.stringify(playerBody)).not.toContain('Культ следит');

    const gmView = await journalGet(
      req(url(party.id, '/journal'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect((await gmView.json()).sessions[0]).toMatchObject({
      gmNotes: 'Культ следит',
    });

    const updated = await journalPut(
      jsonRequest(
        url(party.id, `/journal/${sessionId}`),
        'PUT',
        { recap: 'Новый recap', gmNotes: '' },
        { cookie: gmCookie, 'if-match': '"1"' },
      ),
      itemParams(party.id, sessionId),
    );
    expect(updated.status).toBe(200);
    expect((await updated.json()).session).toMatchObject({
      recap: 'Новый recap',
      gmNotes: '',
      rev: 2,
    });

    const removed = await journalDelete(
      req(url(party.id, `/journal/${sessionId}`), 'DELETE', {
        cookie: gmCookie,
      }),
      itemParams(party.id, sessionId),
    );
    expect(removed.status).toBe(200);
  });
});
