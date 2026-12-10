import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DELETE as inviteDelete,
  GET as inviteGet,
  POST as invitePost,
} from '@/app/api/parties/[id]/invite/route';
import { joinPartyByCode } from '@/lib/parties/invites';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { json, req } from '@tests/support/http';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';

const API = 'http://localhost/api/parties';

let dataDir: string;

function inviteUrl(id: string): string {
  return `${API}/${id}/invite`;
}

function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function makeParty() {
  const gm = await register('invite-gm');
  const player = await register('invite-player');
  const party = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: player.uid,
  });
  return { gm, player, party };
}

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('/api/parties/[id]/invite', () => {
  it('выдаёт код мастеру и восстанавливает его в статусе', async () => {
    const { gm, player, party } = await makeParty();
    const url = inviteUrl(party.id);

    const denied = await invitePost(
      json({}, { cookie: cookieFor(player.uid).cookie }),
      paramsFor(party.id),
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'gm_required' });

    const issued = await invitePost(
      json({}, { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    expect(issued.status).toBe(200);
    const issuedBody = await issued.json();
    expect(issuedBody.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(issuedBody.maxUses).toBe(50);

    const status = await inviteGet(
      req(url, 'GET', { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    const statusBody = await status.json();
    // Код детерминирован и возвращается мастеру: перевыпуск ради того,
    // чтобы просто увидеть ссылку, больше не нужен.
    expect(statusBody).toMatchObject({
      active: true,
      uses: 0,
      maxUses: 50,
      displayable: true,
      code: issuedBody.code,
    });

    const playerStatus = await inviteGet(
      req(url, 'GET', { cookie: cookieFor(player.uid).cookie }),
      paramsFor(party.id),
    );
    expect(playerStatus.status).toBe(403);
  });

  it('отзывает код, после чего вступление невозможно', async () => {
    const { gm, party } = await makeParty();
    const url = inviteUrl(party.id);
    const issued = await invitePost(
      json({}, { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    const { code } = await issued.json();

    const revoked = await inviteDelete(
      req(url, 'DELETE', { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    expect(await revoked.json()).toMatchObject({
      success: true,
      revoked: true,
    });

    const status = await inviteGet(
      req(url, 'GET', { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    expect(await status.json()).toMatchObject({ active: false });

    expect(
      await joinPartyByCode({
        code,
        uid: (await register('invite-late')).uid,
        displayName: 'Late',
      }),
    ).toMatchObject({ ok: false, status: 404 });

    const again = await inviteDelete(
      req(url, 'DELETE', { cookie: cookieFor(gm.uid).cookie }),
      paramsFor(party.id),
    );
    expect(await again.json()).toMatchObject({ revoked: false });
  });

  it('валидирует срок и число использований', async () => {
    const { gm, party } = await makeParty();
    const cookie = cookieFor(gm.uid).cookie;

    const badDays = await invitePost(
      json({ days: 0 }, { cookie }),
      paramsFor(party.id),
    );
    expect(badDays.status).toBe(400);
    expect(await badDays.json()).toMatchObject({ reason: 'invalid_lifetime' });

    const badUses = await invitePost(
      json({ maxUses: 51 }, { cookie }),
      paramsFor(party.id),
    );
    expect(badUses.status).toBe(400);
    expect(await badUses.json()).toMatchObject({ reason: 'invalid_max_uses' });

    const custom = await invitePost(
      json({ days: 1, maxUses: 2 }, { cookie }),
      paramsFor(party.id),
    );
    expect(custom.status).toBe(200);
    expect(await custom.json()).toMatchObject({ maxUses: 2 });
  });

  it('перевыпуск убивает старый код, а 21-й запрос упирается в лимитер', async () => {
    const { gm, party } = await makeParty();
    resetAuthRateLimits();
    const cookie = cookieFor(gm.uid).cookie;

    const first = await invitePost(json({}, { cookie }), paramsFor(party.id));
    const firstCode = (await first.json()).code as string;
    const second = await invitePost(json({}, { cookie }), paramsFor(party.id));
    const secondCode = (await second.json()).code as string;
    expect(secondCode).not.toBe(firstCode);

    const late = await register('invite-rotated');
    expect(
      await joinPartyByCode({
        code: firstCode,
        uid: late.uid,
        displayName: 'Late',
      }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(
      await joinPartyByCode({
        code: secondCode,
        uid: late.uid,
        displayName: 'Late',
      }),
    ).toMatchObject({ ok: true });

    // 20 перевыпусков в минуту разрешены (два уже было), 21-й — 429.
    let last: Response | null = null;
    for (let attempt = 0; attempt < 19; attempt += 1) {
      last = await invitePost(json({}, { cookie }), paramsFor(party.id));
    }
    expect(last?.status).toBe(429);
    expect(last?.headers.get('retry-after')).toBeTruthy();
    expect(await last?.json()).toMatchObject({ reason: 'rate_limited' });
  });
});
