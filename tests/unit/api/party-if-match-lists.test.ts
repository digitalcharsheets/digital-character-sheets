import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as chapterPost } from '@/app/api/parties/[id]/chapters/route';
import { PUT as journalPut } from '@/app/api/parties/[id]/journal/[sessionId]/route';
import { POST as journalPost } from '@/app/api/parties/[id]/journal/route';
import { PUT as notePut } from '@/app/api/parties/[id]/notes/[docId]/route';
import {
  GET as notesGet,
  POST as notesPost,
} from '@/app/api/parties/[id]/notes/route';
import {
  GET as sceneGet,
  PATCH as scenePatch,
} from '@/app/api/parties/[id]/scenes/[sceneId]/route';
import {
  POST as scenePost,
  GET as scenesGet,
} from '@/app/api/parties/[id]/scenes/route';
import { PUT as sharedPut } from '@/app/api/parties/[id]/shared/[docId]/route';
import { POST as sharedPost } from '@/app/api/parties/[id]/shared/route';

import { removeDir, useTempDataDir } from '@tests/support';
import { json, jsonRequest, req } from '@tests/support/http';
import {
  itemParams,
  paramsFor,
  partyUrl,
  sceneParams,
  setupParty,
} from '@tests/support/party-http';

/**
 * `If-Match`-списки (`"1", "2"`): для документа, сцены и раскладки (`scenesRev`)
 * запись проходит, если текущая ревизия входит в список; иначе — `409`.
 * `*`, битый формат (`400`) и отсутствие заголовка (`428`) ведут себя как
 * раньше. Сравнение идёт под локом сервиса, поэтому устаревший тег не пишет.
 */

let dataDir: string;
let party: Awaited<ReturnType<typeof setupParty>>['party'];
let gmCookie: string;

beforeEach(async () => {
  dataDir = useTempDataDir();
  const setup = await setupParty('ifmatch');
  party = setup.party;
  gmCookie = setup.gmCookie;
});

afterEach(() => {
  removeDir(dataDir);
});

function withMatch(ifMatch?: string): Record<string, string> {
  return ifMatch === undefined
    ? { cookie: gmCookie }
    : { cookie: gmCookie, 'if-match': ifMatch };
}

describe('If-Match-списки документов', () => {
  it('заметка: "1", "2" и "2", "1" принимаются, устаревший список — 409', async () => {
    const created = await notesPost(
      json({ title: 'Тайна', body: 'v1' }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    const docId = (await created.json()).doc.id as string;
    const url = partyUrl(party.id, `/notes/${docId}`);
    const put = (body: string, ifMatch?: string) =>
      notePut(
        jsonRequest(url, 'PUT', { body }, withMatch(ifMatch)),
        itemParams(party.id, docId),
      );

    const first = await put('v2', '"1", "2"');
    expect(first.status).toBe(200);
    expect((await first.json()).doc).toMatchObject({ body: 'v2', rev: 2 });

    const second = await put('v3', '"2", "1"');
    expect(second.status).toBe(200);
    expect((await second.json()).doc).toMatchObject({ body: 'v3', rev: 3 });

    const stale = await put('stale', '"1", "2"');
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      reason: 'rev_mismatch',
      rev: 3,
    });

    const any = await put('v4', '*');
    expect(any.status).toBe(200);
    expect((await any.json()).doc).toMatchObject({ body: 'v4', rev: 4 });

    expect((await put('bad', '"4", bad')).status).toBe(400);
    expect((await put('bad', '*, "4"')).status).toBe(400);
    expect((await put('missing')).status).toBe(428);

    const list = await notesGet(
      req(partyUrl(party.id, '/notes'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect((await list.json()).docs[0]).toMatchObject({
      body: 'v4',
      rev: 4,
    });
  });

  it('общий документ и сессия журнала: список тоже сверяется по текущей ревизии', async () => {
    const shared = await sharedPost(
      json(
        { title: 'Раздатка', body: 'v1', kind: 'handout', visibility: 'all' },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    const sharedId = (await shared.json()).doc.id as string;
    const sharedUrl = partyUrl(party.id, `/shared/${sharedId}`);
    const sharedFirst = await sharedPut(
      jsonRequest(sharedUrl, 'PUT', { body: 'v2' }, withMatch('"2", "1"')),
      itemParams(party.id, sharedId),
    );
    expect(sharedFirst.status).toBe(200);
    expect((await sharedFirst.json()).doc).toMatchObject({
      body: 'v2',
      rev: 2,
    });
    const sharedStale = await sharedPut(
      jsonRequest(sharedUrl, 'PUT', { body: 'stale' }, withMatch('"1", "3"')),
      itemParams(party.id, sharedId),
    );
    expect(sharedStale.status).toBe(409);
    expect(await sharedStale.json()).toMatchObject({
      reason: 'rev_mismatch',
      rev: 2,
    });

    const session = await journalPost(
      json(
        {
          title: 'Сессия 1',
          date: '2026-05-12',
          recap: 'v1',
          attendance: [],
        },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    const sessionId = (await session.json()).session.id as string;
    const sessionUrl = partyUrl(party.id, `/journal/${sessionId}`);
    const journalFirst = await journalPut(
      jsonRequest(sessionUrl, 'PUT', { recap: 'v2' }, withMatch('"1", "2"')),
      itemParams(party.id, sessionId),
    );
    expect(journalFirst.status).toBe(200);
    expect((await journalFirst.json()).session).toMatchObject({
      recap: 'v2',
      rev: 2,
    });
    const journalStale = await journalPut(
      jsonRequest(sessionUrl, 'PUT', { recap: 'stale' }, withMatch('"1", "3"')),
      itemParams(party.id, sessionId),
    );
    expect(journalStale.status).toBe(409);
    expect(await journalStale.json()).toMatchObject({
      reason: 'rev_mismatch',
      rev: 2,
    });
  });
});

describe('If-Match-списки сцены и раскладки', () => {
  it('сцена: список принимается по текущей ревизии, несовпадение — 409', async () => {
    const created = await scenePost(
      json({ name: 'Сцена' }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    const sceneId = (await created.json()).scene.id as string;
    const url = partyUrl(party.id, `/scenes/${sceneId}`);
    const patch = (name: string, ifMatch?: string) =>
      scenePatch(
        jsonRequest(url, 'PATCH', { name }, withMatch(ifMatch)),
        sceneParams(party.id, sceneId),
      );

    const first = await patch('v2', '"1", "2"');
    expect(first.status).toBe(200);
    expect((await first.json()).scene).toMatchObject({ name: 'v2', rev: 2 });

    const second = await patch('v3', '"2", "1"');
    expect(second.status).toBe(200);
    expect((await second.json()).scene).toMatchObject({ name: 'v3', rev: 3 });

    const stale = await patch('stale', '"1", "2"');
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      reason: 'rev_mismatch',
      rev: 3,
    });

    const any = await patch('v4', '*');
    expect(any.status).toBe(200);
    expect((await any.json()).scene).toMatchObject({ name: 'v4', rev: 4 });

    expect((await patch('bad', '"4", bad')).status).toBe(400);
    expect((await patch('bad', '*, "4"')).status).toBe(400);
    expect((await patch('missing')).status).toBe(428);

    const read = await sceneGet(
      req(partyUrl(party.id, `/scenes/${sceneId}`), 'GET', {
        cookie: gmCookie,
      }),
      sceneParams(party.id, sceneId),
    );
    expect((await read.json()).scene).toMatchObject({ name: 'v4', rev: 4 });
  });

  it('главы/локации: список If-Match по scenesRev', async () => {
    await scenePost(
      json({ name: 'Сцена' }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    const list = await scenesGet(
      req(partyUrl(party.id, '/scenes'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    const before = (await list.json()).scenesRev as number;
    expect(before).toBe(1);
    const postChapter = (name: string, ifMatch?: string) =>
      chapterPost(
        jsonRequest(
          partyUrl(party.id, '/chapters'),
          'POST',
          { name },
          withMatch(ifMatch),
        ),
        paramsFor(party.id),
      );

    const first = await postChapter('Первая', '"1", "2"');
    expect(first.status).toBe(201);
    expect((await first.json()).scenesRev).toBe(2);

    const second = await postChapter('Вторая', '"1", "2"');
    expect(second.status).toBe(201);
    expect((await second.json()).scenesRev).toBe(3);

    const stale = await postChapter('Третья', '"1", "2"');
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      reason: 'rev_mismatch',
      scenesRev: 3,
    });

    const any = await postChapter('Четвёртая', '*');
    expect(any.status).toBe(201);
    expect((await any.json()).scenesRev).toBe(4);

    expect((await postChapter('Битая', '"4", bad')).status).toBe(400);
    expect((await postChapter('Без заголовка')).status).toBe(428);
  });
});
