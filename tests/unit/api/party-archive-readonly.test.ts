/**
 * Архивный стол — read-only матрица на сервере: любая пользовательская
 * мутация получает `403 party_archived`, чтение (карточка, список архива,
 * ростер, лист по гранту) остаётся доступным обеим ролям, а удаление в
 * корзину владельцу по-прежнему разрешено. Проверяются настоящие route
 * handler'ы; UI-гейты (баннер, скрытые кнопки) живут в page.tsx и
 * проверяются типами/визуальными сценариями.
 */

import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as partyCharacterGet } from '@/app/api/parties/[id]/characters/[memberId]/[characterId]/route';
import { GET as rosterGet } from '@/app/api/parties/[id]/characters/route';
import { PUT as grantsPut } from '@/app/api/parties/[id]/grants/route';
import { POST as invitePost } from '@/app/api/parties/[id]/invite/route';
import { POST as journalPost } from '@/app/api/parties/[id]/journal/route';
import { POST as notesPost } from '@/app/api/parties/[id]/notes/route';
import {
  GET as partyGet,
  PATCH as partyPatch,
} from '@/app/api/parties/[id]/route';
import { PUT as sharedPut } from '@/app/api/parties/[id]/shared/[docId]/route';
import { POST as sharedPost } from '@/app/api/parties/[id]/shared/route';
import { POST as joinRoute } from '@/app/api/parties/join/route';
import { GET as partiesGet } from '@/app/api/parties/route';
import { replaceMemberGrants } from '@/lib/parties/grants';
import { issueInvite } from '@/lib/parties/invites';
import { readPartyRecord } from '@/lib/parties/store';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';
import { saveCharacterToServer } from '@/lib/server-storage';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { json, jsonRequest, req } from '@tests/support/http';
import {
  createPartyWithPlayer,
  PARTY_TEST_SYSTEM,
} from '@tests/support/party-fixtures';
import {
  archiveAs,
  deleteAs,
  itemParams,
  paramsFor,
  PARTY_API,
  partyDisplayRouteDir,
  partyTrashEntries,
  partyUrl,
} from '@tests/support/party-http';

let dataDir: string;

function characterParams(id: string, memberId: string, characterId: string) {
  return { params: Promise.resolve({ id, memberId, characterId }) };
}

/**
 * Стол с игроком, его листом и грантом, уже убранный в архив. Грант выдаётся
 * до архивации: после неё `PUT /grants` запрещён, а чтение листа по гранту
 * должно продолжать работать.
 */
async function setupArchivedParty() {
  const gm = await register('readonly-gm');
  const player = await register('readonly-player');
  const party = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: player.uid,
  });
  await saveCharacterToServer(
    player.uid,
    makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-a', name: 'A' }),
  );

  const record = await readPartyRecord(party.id);
  if (!record) throw new Error('партия исчезла до архива');
  const member = record.members.find((item) => item.uid === player.uid);
  if (!member) throw new Error('в партии нет игрока');

  const granted = await replaceMemberGrants({
    partyId: party.id,
    actorUid: player.uid,
    grants: [{ characterId: 'char-a' }],
    expectedGrantsRev: record.grantsRev,
  });
  if (!granted.ok) throw new Error('грант не выдался до архива');

  const gmCookie = cookieFor(gm.uid).cookie;
  const playerCookie = cookieFor(player.uid).cookie;
  const archived = await archiveAs(gmCookie, party.id);
  expect(archived.status).toBe(200);

  return { gm, player, party, member, gmCookie, playerCookie };
}

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('архивный стол: мутации отвечают 403 party_archived', () => {
  it('PATCH карточки запрещён даже владельцу', async () => {
    const { party, gmCookie } = await setupArchivedParty();

    const response = await partyPatch(
      jsonRequest(
        partyUrl(party.id),
        'PATCH',
        { name: 'Переименование после архива' },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      success: false,
      reason: 'party_archived',
    });
  });

  it('POST invite запрещён, а выпущенный до архива код не вступает', async () => {
    const gm = await register('readonly-invite-gm');
    const player = await register('readonly-invite-player');
    const party = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
    });
    const gmCookie = cookieFor(gm.uid).cookie;

    const issued = await issueInvite(party.id, gm.uid);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect((await archiveAs(gmCookie, party.id)).status).toBe(200);

    const reissue = await invitePost(
      json({}, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(reissue.status).toBe(403);
    expect(await reissue.json()).toMatchObject({ reason: 'party_archived' });

    // Код пережил архивацию, но join не должен ни вступить, ни поменять
    // `uses`: `findPartyByInviteCode` отсекает архивные столы.
    const joiner = await register('readonly-invite-joiner');
    const joined = await joinRoute(
      json({ code: issued.code }, { cookie: cookieFor(joiner.uid).cookie }),
    );
    expect(joined.status).toBe(404);
    expect(await joined.json()).toMatchObject({ reason: 'not_found' });

    const stored = await readPartyRecord(party.id);
    expect(stored?.members).toHaveLength(2);
    expect(stored?.invite?.uses).toBe(0);
  });

  it('PUT grants запрещён игроку', async () => {
    const { party, playerCookie } = await setupArchivedParty();

    const response = await grantsPut(
      jsonRequest(
        partyUrl(party.id, '/grants'),
        'PUT',
        { grants: [] },
        { cookie: playerCookie, 'if-match': '*' },
      ),
      paramsFor(party.id),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: 'party_archived' });
  });

  it('POST notes и POST journal запрещены мастеру', async () => {
    const { party, gmCookie } = await setupArchivedParty();

    const note = await notesPost(
      json({ title: 'Заметка', body: 'Текст' }, { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(note.status).toBe(403);
    expect(await note.json()).toMatchObject({ reason: 'party_archived' });

    const session = await journalPost(
      json(
        { title: 'Сессия', date: '2026-05-12', recap: 'Итоги' },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(session.status).toBe(403);
    expect(await session.json()).toMatchObject({ reason: 'party_archived' });
  });

  it('PUT общего документа запрещён мастеру', async () => {
    const gm = await register('readonly-doc-gm');
    const player = await register('readonly-doc-player');
    const party = await createPartyWithPlayer({
      ownerUid: gm.uid,
      playerUid: player.uid,
    });
    const gmCookie = cookieFor(gm.uid).cookie;

    const created = await sharedPost(
      json(
        {
          title: 'Раздатка',
          body: 'Текст',
          kind: 'handout',
          visibility: 'all',
        },
        { cookie: gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(created.status).toBe(201);
    const docId = (await created.json()).doc.id as string;
    expect((await archiveAs(gmCookie, party.id)).status).toBe(200);

    const updated = await sharedPut(
      jsonRequest(
        partyUrl(party.id, `/shared/${docId}`),
        'PUT',
        { body: 'Новый текст' },
        { cookie: gmCookie, 'if-match': '"1"' },
      ),
      itemParams(party.id, docId),
    );
    expect(updated.status).toBe(403);
    expect(await updated.json()).toMatchObject({ reason: 'party_archived' });
  });
});

describe('архивный стол: чтение остаётся доступным', () => {
  it('карточка, список архива, ростер и лист по гранту читаются gm и player', async () => {
    const { party, member, gmCookie, playerCookie } =
      await setupArchivedParty();

    for (const cookie of [gmCookie, playerCookie]) {
      const detail = await partyGet(
        req(partyUrl(party.id), 'GET', { cookie }),
        paramsFor(party.id),
      );
      expect(detail.status).toBe(200);
      const detailBody = await detail.json();
      expect(detailBody.party).toMatchObject({ id: party.id });
      expect(detailBody.party.archivedAt).toBeTypeOf('string');

      const list = await partiesGet(
        req(`${PARTY_API}?archived=1`, 'GET', { cookie }),
      );
      expect(list.status).toBe(200);
      const listBody = await list.json();
      expect(listBody.parties.map((item: { id: string }) => item.id)).toContain(
        party.id,
      );

      const roster = await rosterGet(
        req(partyUrl(party.id, '/characters'), 'GET', { cookie }),
        paramsFor(party.id),
      );
      expect(roster.status).toBe(200);
      const rosterBody = await roster.json();
      expect(rosterBody.characters).toHaveLength(1);
      expect(rosterBody.characters[0]).toMatchObject({
        memberId: member.id,
        characterId: 'char-a',
        available: true,
      });

      const sheet = await partyCharacterGet(
        req(partyUrl(party.id, `/characters/${member.id}/char-a`), 'GET', {
          cookie,
        }),
        characterParams(party.id, member.id, 'char-a'),
      );
      expect(sheet.status).toBe(200);
      const sheetBody = await sheet.json();
      expect(sheetBody).toMatchObject({ success: true, mode: 'sheet' });
      expect(sheetBody.character.id).toBe('char-a');
    }
  });
});

describe('DELETE архивного стола', () => {
  it('владелец по-прежнему уводит стол в .trash/parties', async () => {
    const { party, gmCookie } = await setupArchivedParty();

    const deleted = await deleteAs(gmCookie, party.id);
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toMatchObject({
      success: true,
      restoreDays: 14,
    });

    const entries = partyTrashEntries(party.id);
    expect(entries.some((entry) => entry.startsWith(`${party.id}-`))).toBe(
      true,
    );
  });
});

describe('display на архиве (P4)', () => {
  it('отдельного маршрута нет: архивный дисплей недоступен по отсутствию', async () => {
    const { party, gmCookie } = await setupArchivedParty();

    // Телевизионный дисплей — следующий этап; публичного маршрута
    // `/api/parties/[id]/display` нет, поэтому архив закрыт отсутствием
    // экрана, а не флагом в данных. Появление каталога здесь — сигнал, что
    // P4 нужно осознанно решить, как ведёт себя архив.
    expect(fs.existsSync(partyDisplayRouteDir())).toBe(false);

    const detail = await partyGet(
      req(partyUrl(party.id), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(detail.status).toBe(200);
    expect(await detail.text()).not.toContain('displayToken');
  });
});
