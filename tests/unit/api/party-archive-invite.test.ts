/**
 * Архивный стол не меняет инвайт: выпуск и отзыв кода — записи в
 * `party.json`, поэтому оба отвечают `403 party_archived`, а чтение статуса
 * остаётся разрешённым и не отдаёт код. Отдельный файл, чтобы не раздувать
 * `party-archive-readonly.test.ts` за лимит раскладки.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DELETE as inviteDelete,
  GET as inviteGet,
  POST as invitePost,
} from '@/app/api/parties/[id]/invite/route';
import { readPartyRecord } from '@/lib/parties/store';

import { removeDir, useTempDataDir } from '@tests/support';
import { json, req } from '@tests/support/http';
import {
  archiveAs,
  paramsFor,
  partyUrl,
  restoreAs,
  setupParty,
} from '@tests/support/party-http';

let dataDir: string;

function revokeAs(cookie: string, id: string) {
  return inviteDelete(
    req(partyUrl(id, '/invite'), 'DELETE', { cookie }),
    paramsFor(id),
  );
}

/** Выпустить код и вернуть его: без кода нечего проверять на утечку. */
async function issueCode(cookie: string, id: string): Promise<string> {
  const response = await invitePost(json({}, { cookie }), paramsFor(id));
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
  return body.code;
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('инвайт архивного стола', () => {
  it('отзыв запрещён владельцу, статус читается и восстанавливает код', async () => {
    const { party, gmCookie, playerCookie } =
      await setupParty('invite-archive');
    const code = await issueCode(gmCookie, party.id);
    expect((await archiveAs(gmCookie, party.id)).status).toBe(200);

    const ownerRevoke = await revokeAs(gmCookie, party.id);
    expect(ownerRevoke.status).toBe(403);
    expect(await ownerRevoke.json()).toMatchObject({
      success: false,
      reason: 'party_archived',
    });

    // Роль проверяется раньше состояния: игрок и на архиве не мастер.
    const playerRevoke = await revokeAs(playerCookie, party.id);
    expect(playerRevoke.status).toBe(403);
    expect(await playerRevoke.json()).toMatchObject({ reason: 'gm_required' });

    // Отзыв — запись в party.json, поэтому код остался на месте.
    expect((await readPartyRecord(party.id))?.invite).not.toBeNull();

    const status = await inviteGet(
      req(partyUrl(party.id, '/invite'), 'GET', { cookie: gmCookie }),
      paramsFor(party.id),
    );
    expect(status.status).toBe(200);
    const statusBody = await status.json();
    expect(statusBody).toMatchObject({
      success: true,
      active: true,
      uses: 0,
      maxUses: 50,
    });
    // На архиве статус только читается; код восстановим, потому что он
    // детерминирован, а не хранится в party.json.
    expect(statusBody).toMatchObject({ displayable: true, code });

    expect((await restoreAs(gmCookie, party.id)).status).toBe(200);
    const revoked = await revokeAs(gmCookie, party.id);
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toMatchObject({
      success: true,
      revoked: true,
    });
    expect((await readPartyRecord(party.id))?.invite).toBeNull();
  });

  it('архив без кода тоже 403, а не идемпотентный 200', async () => {
    const { party, gmCookie } = await setupParty('invite-archive');
    expect((await archiveAs(gmCookie, party.id)).status).toBe(200);

    const response = await revokeAs(gmCookie, party.id);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ reason: 'party_archived' });
  });

  it('активный стол по-прежнему отзывает код идемпотентно', async () => {
    const { party, gmCookie } = await setupParty('invite-archive');
    await issueCode(gmCookie, party.id);

    const first = await revokeAs(gmCookie, party.id);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ success: true, revoked: true });

    const second = await revokeAs(gmCookie, party.id);
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({
      success: true,
      revoked: false,
    });
  });
});
