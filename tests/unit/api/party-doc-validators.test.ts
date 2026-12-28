import fs from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  GET as journalGet,
  POST as journalPost,
} from '@/app/api/parties/[id]/journal/route';
import {
  GET as notesGet,
  POST as notesPost,
} from '@/app/api/parties/[id]/notes/route';
import {
  GET as sharedGet,
  POST as sharedPost,
} from '@/app/api/parties/[id]/shared/route';
import { readPartyRecord, updateParty } from '@/lib/parties';
import {
  clearReadCache,
  getPartyJournalFile,
  getPartyNotesFile,
} from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor } from '@tests/support/character-flows';
import { json, req } from '@tests/support/http';
import { createPartyWithDisplayGrants } from '@tests/support/party-display-grants';
import { paramsFor, partyUrl } from '@tests/support/party-http';

/**
 * Валидаторы списков документов: ранний 304 до чтения файла, сильный ETag,
 * смена входа даёт новый ответ, а права/зритель проверяются до раннего 304.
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
  const { gm, playerA, playerB, party } =
    await createPartyWithDisplayGrants('doc-etag');
  return {
    gm,
    playerA,
    playerB,
    party,
    gmCookie: cookieFor(gm.uid).cookie,
    playerCookie: cookieFor(playerA.uid).cookie,
    record: (await readPartyRecord(party.id))!,
  };
}

describe('ранний 304 списков документов', () => {
  it('заметки: 304 без чтения notes.json, запись меняет тело и ETag', async () => {
    const { party, gmCookie } = await setup();
    const created = await notesPost(
      json({ title: 'Тайна', body: 'текст' }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(created.status).toBe(201);

    const first = await notesGet(
      req(partyUrl(party.id, '/notes'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag');
    expect(etag).toMatch(/^"[A-Za-z0-9_-]{27}"$/);
    expect(first.headers.get('cache-control')).toBe('private, no-cache');

    clearReadCache();
    const readSpy = vi.spyOn(fs, 'readFile');
    const second = await notesGet(
      req(partyUrl(party.id, '/notes'), 'GET', {
        cookie: gmCookie,
        'if-none-match': etag!,
      }),
      paramsFor(party.id),
    );
    expect(second.status).toBe(304);
    expect(second.headers.get('etag')).toBe(etag);
    expect(await second.text()).toBe('');
    const notesFile = getPartyNotesFile(party.id)!;
    expect(
      readSpy.mock.calls.filter(([file]) => String(file) === notesFile),
    ).toHaveLength(0);
    readSpy.mockRestore();

    await notesPost(
      json({ title: 'Вторая', body: 'новое' }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    const changed = await notesGet(
      req(partyUrl(party.id, '/notes'), 'GET', {
        cookie: gmCookie,
        'if-none-match': etag!,
      }),
      paramsFor(party.id),
    );
    expect(changed.status).toBe(200);
    expect(changed.headers.get('etag')).not.toBe(etag);
    expect((await changed.json()).docs).toHaveLength(2);
  });

  it('журнал: 304 без чтения journal.json; роль и настройка проверяются до него', async () => {
    const { party, gmCookie, playerCookie } = await setup();
    const created = await journalPost(
      json(
        {
          title: 'Сессия',
          date: '2026-06-01',
          recap: 'Кратко',
          gmNotes: 'Тайное',
          attendance: [],
        },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(created.status).toBe(201);

    const gmFirst = await journalGet(
      req(partyUrl(party.id, '/journal'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(gmFirst.status).toBe(200);
    const gmEtag = gmFirst.headers.get('etag')!;
    const gmBody = (await gmFirst.json()) as {
      sessions: Array<{ gmNotes?: string }>;
    };
    expect(gmBody.sessions[0]).toBeTruthy();

    // Игрок с чужим (GM) ETag не получает 304: его ответ другой, а без
    // права доступа проверка роли должна успеть раньше.
    const playerFirst = await journalGet(
      req(partyUrl(party.id, '/journal'), 'GET', {
        cookie: playerCookie,
        'if-none-match': gmEtag,
      }),
      paramsFor(party.id),
    );
    expect(playerFirst.status).toBe(200);
    const playerEtag = playerFirst.headers.get('etag')!;
    expect(playerEtag).not.toBe(gmEtag);

    clearReadCache();
    const readSpy = vi.spyOn(fs, 'readFile');
    const playerAgain = await journalGet(
      req(partyUrl(party.id, '/journal'), 'GET', {
        cookie: playerCookie,
        'if-none-match': playerEtag,
      }),
      paramsFor(party.id),
    );
    expect(playerAgain.status).toBe(304);
    const journalFile = getPartyJournalFile(party.id)!;
    expect(
      readSpy.mock.calls.filter(([file]) => String(file) === journalFile),
    ).toHaveLength(0);
    readSpy.mockRestore();

    const updated = await updateParty(party.id, (current) => ({
      ...current,
      settings: { ...current.settings, playersSeeJournal: false },
    }));
    expect(updated).not.toBeNull();
    const denied = await journalGet(
      req(partyUrl(party.id, '/journal'), 'GET', {
        cookie: playerCookie,
        'if-none-match': playerEtag,
      }),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'journal_disabled' });
  });

  it('раздатки: ETag зависит от зрителя; запрет не превращается в 304', async () => {
    const { party, gmCookie, playerB, playerCookie, record } = await setup();
    const memberB = record.members.find(
      (member) => member.uid === playerB.uid,
    )!;
    const toAll = await sharedPost(
      json(
        { title: 'Для всех', body: 'A', kind: 'handout', visibility: 'all' },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(toAll.status).toBe(201);
    const onlyB = await sharedPost(
      json(
        {
          title: 'Только B',
          body: 'B',
          kind: 'note',
          visibility: [memberB.id],
        },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(onlyB.status).toBe(201);

    const gmView = await sharedGet(
      req(partyUrl(party.id, '/shared'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(gmView.status).toBe(200);
    const gmEtag = gmView.headers.get('etag')!;
    const gmDocs = ((await gmView.json()) as { docs: unknown[] }).docs;
    expect(gmDocs).toHaveLength(2);

    const playerView = await sharedGet(
      req(partyUrl(party.id, '/shared'), 'GET', {
        cookie: playerCookie,
        'if-none-match': gmEtag,
      }),
      paramsFor(party.id),
    );
    expect(playerView.status).toBe(200);
    expect(playerView.headers.get('etag')).not.toBe(gmEtag);
    const playerDocs = ((await playerView.json()) as { docs: unknown[] }).docs;
    expect(playerDocs).toHaveLength(1);

    const playerRepeat = await sharedGet(
      req(partyUrl(party.id, '/shared'), 'GET', {
        cookie: playerCookie,
        'if-none-match': playerView.headers.get('etag')!,
      }),
      paramsFor(party.id),
    );
    expect(playerRepeat.status).toBe(304);

    // ETag мастера не даёт 304 игроку: его тело уже другое.
    const wrongViewer = await sharedGet(
      req(partyUrl(party.id, '/shared'), 'GET', {
        cookie: playerCookie,
        'if-none-match': gmEtag,
      }),
      paramsFor(party.id),
    );
    expect(wrongViewer.status).toBe(200);

    // Выключенные раздатки проверяются до раннего 304 и дают прежний 403.
    const updated = await updateParty(party.id, (current) => ({
      ...current,
      settings: { ...current.settings, playersSeeHandouts: false },
    }));
    expect(updated).not.toBeNull();
    const denied = await sharedGet(
      req(partyUrl(party.id, '/shared'), 'GET', {
        cookie: playerCookie,
        'if-none-match': playerView.headers.get('etag')!,
      }),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'handouts_disabled' });
  });
});
