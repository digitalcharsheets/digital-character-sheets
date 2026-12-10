import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as archivePost } from '@/app/api/parties/[id]/archive/route';
import { PUT as grantsPut } from '@/app/api/parties/[id]/grants/route';
import {
  DELETE as inviteDelete,
  POST as invitePost,
} from '@/app/api/parties/[id]/invite/route';
import { PUT as journalItemPut } from '@/app/api/parties/[id]/journal/[sessionId]/route';
import { POST as journalPost } from '@/app/api/parties/[id]/journal/route';
import { PUT as noteItemPut } from '@/app/api/parties/[id]/notes/[docId]/route';
import { POST as notesPost } from '@/app/api/parties/[id]/notes/route';
import { POST as restorePost } from '@/app/api/parties/[id]/restore/route';
import {
  DELETE as partyDelete,
  PATCH as partyPatch,
} from '@/app/api/parties/[id]/route';
import { PUT as sharedItemPut } from '@/app/api/parties/[id]/shared/[docId]/route';
import { POST as sharedPost } from '@/app/api/parties/[id]/shared/route';

import { removeDir, useTempDataDir } from '@tests/support';
import { register } from '@tests/support/character-flows';
import { jsonRequest, req } from '@tests/support/http';
import { itemParams, paramsFor, partyUrl } from '@tests/support/party-http';
import {
  cookieOf,
  createRecorder,
  seedDocs,
  seedParty,
} from '@tests/support/party-idor';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('матрица записи стола', () => {
  it('роль и членство проверяются для каждой мутации', async () => {
    const recorder = createRecorder();
    const a = await seedParty('idor-w');
    const stranger = await register('idor-w-z');
    const gm = cookieOf(a.gm.uid).cookie;
    const player = cookieOf(a.player.uid).cookie;
    const strangerCookie = cookieOf(stranger.uid).cookie;

    const patch = (cookie?: string) =>
      recorder.call(() =>
        partyPatch(
          jsonRequest(
            partyUrl(a.partyId),
            'PATCH',
            { name: 'Новое имя' },
            cookie ? { cookie } : {},
          ),
          paramsFor(a.partyId),
        ),
      );
    expect((await patch(gm)).status).toBe(200);
    expect((await patch(player)).status).toBe(403);
    expect((await patch(strangerCookie)).status).toBe(404);

    const grants = (cookie?: string) =>
      recorder.call(() =>
        grantsPut(
          jsonRequest(
            partyUrl(a.partyId, '/grants'),
            'PUT',
            { grants: [{ characterId: a.characterId }] },
            { ...(cookie ? { cookie } : {}), 'if-match': '*' },
          ),
          paramsFor(a.partyId),
        ),
      );
    expect((await grants(player)).status).toBe(200);
    expect((await grants(gm)).status).toBe(403);
    expect((await grants(strangerCookie)).status).toBe(404);

    const post = (suffix: string, body: unknown) => (cookie?: string) =>
      recorder.call(() =>
        (suffix === '/notes'
          ? notesPost
          : suffix === '/shared'
            ? sharedPost
            : journalPost)(
          jsonRequest(
            partyUrl(a.partyId, suffix),
            'POST',
            body,
            cookie ? { cookie } : {},
          ),
          paramsFor(a.partyId),
        ),
      );
    const noteBody = { title: 'Новая', body: 'Текст' };
    const sharedBody = {
      title: 'Новая',
      body: 'Текст',
      kind: 'note',
      visibility: 'all',
    };
    const sessionBody = {
      title: 'Новая',
      date: '2026-05-13',
      recap: '',
      attendance: [],
    };
    for (const postOne of [
      post('/notes', noteBody),
      post('/shared', sharedBody),
      post('/journal', sessionBody),
    ]) {
      expect((await postOne(gm)).status).toBe(201);
      expect((await postOne(player)).status).toBe(403);
      expect((await postOne(strangerCookie)).status).toBe(404);
    }

    expect(
      (
        await recorder.call(() =>
          invitePost(
            req(partyUrl(a.partyId, '/invite'), 'POST', { cookie: gm }),
            paramsFor(a.partyId),
          ),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await recorder.call(() =>
          invitePost(
            req(partyUrl(a.partyId, '/invite'), 'POST', { cookie: player }),
            paramsFor(a.partyId),
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await recorder.call(() =>
          inviteDelete(
            req(partyUrl(a.partyId, '/invite'), 'DELETE', {
              cookie: strangerCookie,
            }),
            paramsFor(a.partyId),
          ),
        )
      ).status,
    ).toBe(404);
  });

  it('чужие docId и sessionId не находятся внутри своей партии', async () => {
    const recorder = createRecorder();
    const a = await seedParty('idor-doc-a');
    const b = await seedParty('idor-doc-b');
    await seedDocs(recorder, a.gm, a.partyId);
    const docsB = await seedDocs(recorder, b.gm, b.partyId);
    const cookie = cookieOf(a.gm.uid).cookie;

    const crossNote = await recorder.call(() =>
      noteItemPut(
        jsonRequest(
          partyUrl(a.partyId, `/notes/${docsB.noteId}`),
          'PUT',
          { body: 'x' },
          { cookie, 'if-match': '"1"' },
        ),
        itemParams(a.partyId, docsB.noteId),
      ),
    );
    const crossShared = await recorder.call(() =>
      sharedItemPut(
        jsonRequest(
          partyUrl(a.partyId, `/shared/${docsB.sharedId}`),
          'PUT',
          { body: 'x' },
          { cookie, 'if-match': '"1"' },
        ),
        itemParams(a.partyId, docsB.sharedId),
      ),
    );
    const crossSession = await recorder.call(() =>
      journalItemPut(
        jsonRequest(
          partyUrl(a.partyId, `/journal/${docsB.sessionId}`),
          'PUT',
          { recap: 'x' },
          { cookie, 'if-match': '"1"' },
        ),
        itemParams(a.partyId, docsB.sessionId),
      ),
    );
    expect([crossNote.status, crossShared.status, crossSession.status]).toEqual(
      [404, 404, 404],
    );
  });

  it('архив закрывает записи, restore доступен только мастеру', async () => {
    const recorder = createRecorder();
    const a = await seedParty('idor-arch');
    const gm = cookieOf(a.gm.uid).cookie;
    const player = cookieOf(a.player.uid).cookie;
    const idParams = paramsFor(a.partyId);

    expect(
      (
        await recorder.call(() =>
          archivePost(
            req(partyUrl(a.partyId, '/archive'), 'POST', { cookie: player }),
            idParams,
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await recorder.call(() =>
          archivePost(
            req(partyUrl(a.partyId, '/archive'), 'POST', { cookie: gm }),
            idParams,
          ),
        )
      ).status,
    ).toBe(200);

    const archivedPatch = await recorder.call(() =>
      partyPatch(
        jsonRequest(
          partyUrl(a.partyId),
          'PATCH',
          { name: 'x' },
          { cookie: gm },
        ),
        idParams,
      ),
    );
    expect(archivedPatch.status).toBe(403);
    expect(archivedPatch.body).toMatchObject({ reason: 'party_archived' });

    expect(
      (
        await recorder.call(() =>
          restorePost(
            req(partyUrl(a.partyId, '/restore'), 'POST', { cookie: player }),
            idParams,
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await recorder.call(() =>
          restorePost(
            req(partyUrl(a.partyId, '/restore'), 'POST', { cookie: gm }),
            idParams,
          ),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await recorder.call(() =>
          partyDelete(
            req(partyUrl(a.partyId), 'DELETE', { cookie: player }),
            idParams,
          ),
        )
      ).status,
    ).toBe(403);
  });
});
