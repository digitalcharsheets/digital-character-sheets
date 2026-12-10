import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as characterGet } from '@/app/api/parties/[id]/characters/[memberId]/[characterId]/route';
import { GET as journalGet } from '@/app/api/parties/[id]/journal/route';
import { POST as notesPost } from '@/app/api/parties/[id]/notes/route';
import { GET as partyGet } from '@/app/api/parties/[id]/route';
import {
  GET as sharedGet,
  POST as sharedPost,
} from '@/app/api/parties/[id]/shared/route';
import { GET as partiesGet } from '@/app/api/parties/route';

import { removeDir, useTempDataDir } from '@tests/support';
import { register } from '@tests/support/character-flows';
import { jsonRequest, req } from '@tests/support/http';
import { paramsFor, partyUrl } from '@tests/support/party-http';
import {
  cookieOf,
  createRecorder,
  readCases,
  seedDocs,
  seedParty,
  statuses,
} from '@tests/support/party-idor';

const API = 'http://localhost/api/parties';

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('матрица чтения стола', () => {
  it('мастер читает всё, игрок — без заметок и инвайта, посторонний — 404', async () => {
    const recorder = createRecorder();
    const a = await seedParty('idor-read');
    const stranger = await register('idor-read-z');
    await seedDocs(recorder, a.gm, a.partyId);
    const cases = readCases(recorder, a);

    expect(await statuses(cases, a.gm.uid)).toEqual([
      200, 200, 200, 200, 200, 200, 200,
    ]);
    expect(await statuses(cases, a.player.uid)).toEqual([
      200, 200, 403, 200, 200, 403, 200,
    ]);
    expect(await statuses(cases, stranger.uid)).toEqual([
      404, 404, 404, 404, 404, 404, 404,
    ]);
    expect(await statuses(cases, null)).toEqual([
      401, 401, 401, 401, 401, 401, 401,
    ]);
  });

  it('игрок не видит чужую раздатку и gmNotes, а uid нет ни в одном 2xx', async () => {
    const recorder = createRecorder();
    const a = await seedParty('idor-vis');
    await seedDocs(recorder, a.gm, a.partyId);
    const gmCookie = cookieOf(a.gm.uid).cookie;
    const playerCookie = cookieOf(a.player.uid);

    const hidden = await recorder.call(() =>
      sharedPost(
        jsonRequest(
          partyUrl(a.partyId, '/shared'),
          'POST',
          {
            title: 'Только для второго',
            body: 'Секрет второго игрока',
            kind: 'note',
            visibility: [a.secondMemberId],
          },
          { cookie: gmCookie },
        ),
        paramsFor(a.partyId),
      ),
    );
    expect(hidden.status).toBe(201);

    const shared = await recorder.call(() =>
      sharedGet(
        req(partyUrl(a.partyId, '/shared'), 'GET', playerCookie),
        paramsFor(a.partyId),
      ),
    );
    expect(shared.status).toBe(200);
    expect(shared.text).not.toContain('Секрет второго игрока');

    const journal = await recorder.call(() =>
      journalGet(
        req(partyUrl(a.partyId, '/journal'), 'GET', playerCookie),
        paramsFor(a.partyId),
      ),
    );
    expect(journal.status).toBe(200);
    expect(journal.text).not.toContain('gmNotes');

    // Игрок не может создать заметку мастера даже в своём столе.
    const playerNote = await recorder.call(() =>
      notesPost(
        jsonRequest(
          partyUrl(a.partyId, '/notes'),
          'POST',
          { title: 'Своя', body: 'Текст' },
          { cookie: playerCookie.cookie },
        ),
        paramsFor(a.partyId),
      ),
    );
    expect(playerNote.status).toBe(403);

    const known = [a.gm.uid, a.player.uid, a.secondPlayer.uid];
    for (const result of recorder.bodies) {
      if (result.status >= 300) continue;
      for (const uid of known) {
        expect(
          result.text,
          `${result.status} не должен содержать uid`,
        ).not.toContain(uid);
      }
    }
  });
});

describe('cross-party чтения', () => {
  it('игрок A с id партии B получает 404 на каждом чтении', async () => {
    const recorder = createRecorder();
    const a = await seedParty('idor-x');
    const b = await seedParty('idor-y');
    await seedDocs(recorder, a.gm, a.partyId);
    const foreign = readCases(recorder, {
      ...a,
      partyId: b.partyId,
      memberId: b.memberId,
      characterId: b.characterId,
    });
    expect(await statuses(foreign, a.player.uid)).toEqual([
      404, 404, 404, 404, 404, 404, 404,
    ]);

    const crossSheet = await recorder.call(() =>
      characterGet(
        req(
          partyUrl(a.partyId, `/characters/${b.memberId}/${b.characterId}`),
          'GET',
          cookieOf(a.player.uid),
        ),
        {
          params: Promise.resolve({
            id: a.partyId,
            memberId: b.memberId,
            characterId: b.characterId,
          }),
        },
      ),
    );
    expect(crossSheet.status).toBe(404);
  });

  it('список столов показывает только членства, не чужие столы', async () => {
    const recorder = createRecorder();
    const a = await seedParty('idor-list-a');
    const b = await seedParty('idor-list-b');
    const list = (uid: string) =>
      recorder.call(() =>
        partiesGet(req(`${API}?archived=0`, 'GET', cookieOf(uid))),
      );

    const listA = await list(a.player.uid);
    const listB = await list(b.player.uid);
    expect(listA.status).toBe(200);
    expect(listB.status).toBe(200);
    expect(listA.text).toContain(a.partyId);
    expect(listA.text).not.toContain(b.partyId);
    expect(listB.text).toContain(b.partyId);
    expect(listB.text).not.toContain(a.partyId);
  });

  it('невалидные id отклоняются до файловой системы', async () => {
    const recorder = createRecorder();
    const a = await seedParty('idor-id');
    const badParty = await recorder.call(() =>
      partyGet(req(`${API}/../users`, 'GET', cookieOf(a.gm.uid)), {
        params: Promise.resolve({ id: '../users' }),
      }),
    );
    expect(badParty.status).toBe(400);
    expect(badParty.body).toMatchObject({ reason: 'invalid_id' });

    const badSheet = await recorder.call(() =>
      characterGet(
        req(
          partyUrl(a.partyId, '/characters/m_../char'),
          'GET',
          cookieOf(a.gm.uid),
        ),
        {
          params: Promise.resolve({
            id: a.partyId,
            memberId: 'm_..',
            characterId: '../user',
          }),
        },
      ),
    );
    expect(badSheet.status).toBe(400);
  });
});
