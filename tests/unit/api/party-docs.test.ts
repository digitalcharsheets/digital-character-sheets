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
import { readPartyRecord, updateParty } from '@/lib/parties';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { json, jsonRequest, req } from '@tests/support/http';
import {
  addPartyPlayer,
  createPartyWithPlayer,
} from '@tests/support/party-fixtures';
import { itemParams, paramsFor, partyUrl } from '@tests/support/party-http';

let dataDir: string;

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
      req(partyUrl(party.id, '/notes'), 'GET', { cookie: playerCookie }),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'gm_required' });

    const created = await notesPost(
      json(
        {
          title: 'Тайна',
          body: '## Культ\n\n- Свечи\n- Тайник',
          tag: 'secret',
        },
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
    // Markdown хранится как есть: сервер не нормализует и не экранирует тело.
    expect(createdBody.doc.body).toBe('## Культ\n\n- Свечи\n- Тайник');
    const docId = createdBody.doc.id as string;

    const missingMatch = await notePut(
      jsonRequest(
        partyUrl(party.id, `/notes/${docId}`),
        'PUT',
        {},
        { cookie: gmCookie },
      ),
      itemParams(party.id, docId),
    );
    expect(missingMatch.status).toBe(428);

    const stale = await notePut(
      jsonRequest(
        partyUrl(party.id, `/notes/${docId}`),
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
        partyUrl(party.id, `/notes/${docId}`),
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
      req(partyUrl(party.id, '/notes'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect((await list.json()).docs).toHaveLength(1);

    const removed = await noteDelete(
      req(partyUrl(party.id, `/notes/${docId}`), 'DELETE', {
        cookie: gmCookie,
      }),
      itemParams(party.id, docId),
    );
    expect(removed.status).toBe(200);
    expect(
      (
        await notesGet(
          req(partyUrl(party.id, '/notes'), 'GET', { cookie: gmCookie }),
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
      req(partyUrl(party.id, '/shared'), 'GET', {
        cookie: cookieFor(playerA.uid).cookie,
      }),
      paramsFor(party.id),
    );
    const aBody = (await aList.json()) as {
      docs: Array<{ id: string; visibility?: unknown }>;
    };
    expect(aBody.docs.map((doc) => doc.id)).toEqual([toAllId]);
    // Игроку аудитория не отдаётся: только разрешённые документы + общий
    // бейдж на клиенте; поле visibility в allowlist не входит.
    for (const doc of aBody.docs) {
      expect(doc).not.toHaveProperty('visibility');
    }

    const bList = await sharedGet(
      req(partyUrl(party.id, '/shared'), 'GET', {
        cookie: cookieFor(playerB.uid).cookie,
      }),
      paramsFor(party.id),
    );
    const bBody = (await bList.json()) as {
      docs: Array<{ id: string; visibility?: unknown }>;
    };
    expect(bBody.docs.map((doc) => doc.id).sort()).toEqual(
      [onlyBId, toAllId].sort(),
    );
    for (const doc of bBody.docs) {
      expect(doc).not.toHaveProperty('visibility');
    }
    // Мастер (в том числе архивный — проверяется ролью, а не canEdit) видит
    // аудиторию каждой раздатки.
    const gmList = await sharedGet(
      req(partyUrl(party.id, '/shared'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    const gmDocs = (await gmList.json()).docs as Array<{
      id: string;
      visibility?: unknown;
    }>;
    expect(gmDocs.find((doc) => doc.id === toAllId)?.visibility).toBe('all');
    expect(gmDocs.find((doc) => doc.id === onlyBId)?.visibility).toEqual([
      memberB.id,
    ]);

    const changed = await sharedPut(
      jsonRequest(
        partyUrl(party.id, `/shared/${onlyBId}`),
        'PUT',
        { visibility: 'all' },
        { cookie: gmCookie, 'if-match': '"1"' },
      ),
      itemParams(party.id, onlyBId),
    );
    expect(changed.status).toBe(200);

    const aAfter = await sharedGet(
      req(partyUrl(party.id, '/shared'), 'GET', {
        cookie: cookieFor(playerA.uid).cookie,
      }),
      paramsFor(party.id),
    );
    expect((await aAfter.json()).docs).toHaveLength(2);
  });
});

describe('настройки видимости', () => {
  it('playersSeeHandouts=false закрывает раздатки игроку, но не мастеру', async () => {
    const { gm, playerA, party } = await setup();
    await updateParty(party.id, (current) => ({
      ...current,
      settings: { ...current.settings, playersSeeHandouts: false },
    }));

    const denied = await sharedGet(
      req(partyUrl(party.id, '/shared'), 'GET', {
        cookie: cookieFor(playerA.uid).cookie,
      }),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({
      reason: 'handouts_disabled',
    });

    const gmView = await sharedGet(
      req(partyUrl(party.id, '/shared'), 'GET', {
        cookie: cookieFor(gm.uid).cookie,
      }),
      paramsFor(party.id),
    );
    expect(gmView.status).toBe(200);
  });

  it('playersSeeJournal=false закрывает журнал игроку', async () => {
    const { gm, playerA, party } = await setup();
    await updateParty(party.id, (current) => ({
      ...current,
      settings: { ...current.settings, playersSeeJournal: false },
    }));

    const denied = await journalGet(
      req(partyUrl(party.id, '/journal'), 'GET', {
        cookie: cookieFor(playerA.uid).cookie,
      }),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'journal_disabled' });

    const gmView = await journalGet(
      req(partyUrl(party.id, '/journal'), 'GET', {
        cookie: cookieFor(gm.uid).cookie,
      }),
      paramsFor(party.id),
    );
    expect(gmView.status).toBe(200);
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
      req(partyUrl(party.id, '/journal'), 'GET', {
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
      req(partyUrl(party.id, '/journal'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect((await gmView.json()).sessions[0]).toMatchObject({
      gmNotes: 'Культ следит',
    });

    const updated = await journalPut(
      jsonRequest(
        partyUrl(party.id, `/journal/${sessionId}`),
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
      req(partyUrl(party.id, `/journal/${sessionId}`), 'DELETE', {
        cookie: gmCookie,
      }),
      itemParams(party.id, sessionId),
    );
    expect(removed.status).toBe(200);
  });
});
