import { GET as characterGet } from '@/app/api/parties/[id]/characters/[memberId]/[characterId]/route';
import { GET as rosterGet } from '@/app/api/parties/[id]/characters/route';
import { GET as inviteGet } from '@/app/api/parties/[id]/invite/route';
import {
  GET as journalGet,
  POST as journalPost,
} from '@/app/api/parties/[id]/journal/route';
import {
  GET as notesGet,
  POST as notesPost,
} from '@/app/api/parties/[id]/notes/route';
import { GET as partyGet } from '@/app/api/parties/[id]/route';
import {
  GET as sharedGet,
  POST as sharedPost,
} from '@/app/api/parties/[id]/shared/route';
import { replaceMemberGrants } from '@/lib/parties/grants';
import { readPartyRecord } from '@/lib/parties/store';
import { saveCharacterToServer } from '@/lib/server-storage';

import { makeCharacter } from '@tests/support';

import { cookieFor, register } from './character-flows';
import { jsonRequest, req } from './http';
import {
  addPartyPlayer,
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from './party-fixtures';
import { paramsFor, partyUrl } from './party-http';

/**
 * ─── LANDMARK: PARTY IDOR FIXTURES ────────────────────────────────────────
 * Общая обвязка двух файлов матрицы IDOR: партия собирается прод-функциями,
 * документы создаются роутами (тем же путём, что в приложении), а каждый
 * ответ записывается в `Recorder` для скана на uid.
 *
 * Вынесено в support, чтобы read/write-сценарии не держали по копии
 * одинакового seed и не упирались в лимит 400 строк на файл теста.
 */

export interface Account {
  uid: string;
  username: string;
}

export interface SeededParty {
  gm: Account;
  player: Account;
  secondPlayer: Account;
  partyId: string;
  memberId: string;
  secondMemberId: string;
  characterId: string;
  grantsRev: number;
}

export interface SeededDocs {
  noteId: string;
  sharedId: string;
  sessionId: string;
}

export type Body = Record<string, unknown> | null;

export interface Result {
  status: number;
  text: string;
  body: Body;
}

export interface Recorder {
  bodies: Result[];
  call: (run: () => Promise<Response>) => Promise<Result>;
}

/** Запоминает каждый ответ: скан uid идёт по накопленным 2xx. */
export function createRecorder(): Recorder {
  const bodies: Result[] = [];
  return {
    bodies,
    async call(run) {
      const response = await run();
      const text = await response.text();
      const body = (text ? JSON.parse(text) : null) as Body;
      const result = { status: response.status, text, body };
      bodies.push(result);
      return result;
    },
  };
}

export function cookieOf(uid: string): { cookie: string } {
  return { cookie: cookieFor(uid).cookie };
}

/** Партия с мастером, игроком и вторым игроком; у игрока — грант на свой лист. */
export async function seedParty(prefix: string): Promise<SeededParty> {
  const gm = await register(`${prefix}-gm`);
  const player = await register(`${prefix}-p1`);
  const secondPlayer = await register(`${prefix}-p2`);
  const party = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: player.uid,
    ownerDisplayName: `${prefix} GM`,
    playerDisplayName: `${prefix} P1`,
  });
  await addPartyPlayer(party.id, secondPlayer.uid, `${prefix} P2`);

  const characterId = `${prefix}-pc`;
  await saveCharacterToServer(
    player.uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: characterId, name: `${prefix} PC` }),
  );

  const created = (await readPartyRecord(party.id))!;
  await replaceMemberGrants({
    partyId: party.id,
    actorUid: player.uid,
    grants: [{ characterId }],
    expectedGrantsRev: created.grantsRev,
  });

  const updated = (await readPartyRecord(party.id))!;
  const member = updated.members.find((item) => item.uid === player.uid)!;
  const secondMember = updated.members.find(
    (item) => item.uid === secondPlayer.uid,
  )!;
  return {
    gm,
    player,
    secondPlayer,
    partyId: updated.id,
    memberId: member.id,
    secondMemberId: secondMember.id,
    characterId,
    grantsRev: updated.grantsRev,
  };
}

/** Документ каждой коллекции — нужен как чужой id для cross-party проверок. */
export async function seedDocs(
  recorder: Recorder,
  owner: Account,
  partyId: string,
): Promise<SeededDocs> {
  const cookie = cookieOf(owner.uid).cookie;
  const note = await recorder.call(() =>
    notesPost(
      jsonRequest(
        partyUrl(partyId, '/notes'),
        'POST',
        { title: 'Тайна мастера', body: 'Культ следит', tag: 'secret' },
        { cookie },
      ),
      paramsFor(partyId),
    ),
  );
  const shared = await recorder.call(() =>
    sharedPost(
      jsonRequest(
        partyUrl(partyId, '/shared'),
        'POST',
        {
          title: 'Раздатка',
          body: 'Общая сцена',
          kind: 'handout',
          visibility: 'all',
        },
        { cookie },
      ),
      paramsFor(partyId),
    ),
  );
  const session = await recorder.call(() =>
    journalPost(
      jsonRequest(
        partyUrl(partyId, '/journal'),
        'POST',
        {
          title: 'Сессия',
          date: '2026-05-12',
          recap: 'Итог',
          gmNotes: 'Секрет',
          attendance: [],
        },
        { cookie },
      ),
      paramsFor(partyId),
    ),
  );
  if (note.status !== 201 || shared.status !== 201 || session.status !== 201) {
    throw new Error(
      `party fixture: документы не созданы (${note.status}/${shared.status}/${session.status})`,
    );
  }
  return {
    noteId: (note.body!.doc as { id: string }).id,
    sharedId: (shared.body!.doc as { id: string }).id,
    sessionId: (session.body!.session as { id: string }).id,
  };
}

export interface ReadCase {
  name: string;
  run: (uid: string | null) => Promise<Result>;
}

/** Все чтения стола: статусы по ролям и без членства проверяет тест. */
export function readCases(recorder: Recorder, seed: SeededParty): ReadCase[] {
  const url = (suffix = '') => partyUrl(seed.partyId, suffix);
  const idParams = paramsFor(seed.partyId);
  const sheetParams = {
    params: Promise.resolve({
      id: seed.partyId,
      memberId: seed.memberId,
      characterId: seed.characterId,
    }),
  };
  const headers = (uid: string | null) => (uid ? cookieOf(uid) : {});
  return [
    {
      name: 'карточка',
      run: (uid) =>
        recorder.call(() =>
          partyGet(req(url(), 'GET', headers(uid)), idParams),
        ),
    },
    {
      name: 'ростер',
      run: (uid) =>
        recorder.call(() =>
          rosterGet(req(url('/characters'), 'GET', headers(uid)), idParams),
        ),
    },
    {
      name: 'заметки мастера',
      run: (uid) =>
        recorder.call(() =>
          notesGet(req(url('/notes'), 'GET', headers(uid)), idParams),
        ),
    },
    {
      name: 'раздатки',
      run: (uid) =>
        recorder.call(() =>
          sharedGet(req(url('/shared'), 'GET', headers(uid)), idParams),
        ),
    },
    {
      name: 'журнал',
      run: (uid) =>
        recorder.call(() =>
          journalGet(req(url('/journal'), 'GET', headers(uid)), idParams),
        ),
    },
    {
      name: 'статус инвайта',
      run: (uid) =>
        recorder.call(() =>
          inviteGet(req(url('/invite'), 'GET', headers(uid)), idParams),
        ),
    },
    {
      name: 'лист по гранту',
      run: (uid) =>
        recorder.call(() =>
          characterGet(
            req(
              url(`/characters/${seed.memberId}/${seed.characterId}`),
              'GET',
              headers(uid),
            ),
            sheetParams,
          ),
        ),
    },
  ];
}

export async function statuses(
  cases: ReadCase[],
  uid: string | null,
): Promise<number[]> {
  const result: number[] = [];
  for (const item of cases) {
    result.push((await item.run(uid)).status);
  }
  return result;
}
