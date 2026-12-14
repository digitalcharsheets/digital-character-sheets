import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  GET as joinPreview,
  POST as joinRoute,
} from '@/app/api/parties/join/route';
import {
  createParty,
  hashInviteCode,
  issueInvite,
  readPartyRecord,
  updateParty,
} from '@/lib/parties';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor, register } from '@tests/support/character-flows';
import { json } from '@tests/support/http';

const NOW = Date.parse('2026-05-12T18:00:00.000Z');

let dataDir: string;

async function makeParty(gmUid: string, gmName: string) {
  return createParty({
    name: 'Стол',
    systemId: 'test-system',
    ownerUid: gmUid,
    ownerDisplayName: gmName,
    nowMs: NOW,
  });
}

async function postJoin(body: unknown, cookie?: string) {
  return joinRoute(json(body, cookie ? { cookie } : {}));
}

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('POST /api/parties/join', () => {
  it('GET-превью не экспортирует членство: только данные стола', async () => {
    const gm = await register('join-preview-gm');
    const player = await register('join-preview-player');
    const party = await makeParty(gm.uid, gm.displayName);
    const issued = await issueInvite(party.id, gm.uid);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    const response = await joinPreview(
      new Request(
        `http://localhost/api/parties/join?code=${encodeURIComponent(issued.code)}`,
        { headers: { cookie: cookieFor(player.uid).cookie } },
      ),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      success: true,
      name: 'Стол',
      systemId: 'test-system',
      alreadyMember: false,
    });
    expect(body.defaultGrant).toMatchObject({ mode: 'sheet' });

    // Код не израсходован, членство не создано.
    const after = (await readPartyRecord(party.id))!;
    expect(after.invite?.uses).toBe(0);
    expect(after.members).toHaveLength(party.members.length);
  });

  it('GET-превью: 401 без сессии, 404 на неверный код, alreadyMember у участника', async () => {
    const anonymous = await joinPreview(
      new Request('http://localhost/api/parties/join?code=ABCDEFGH'),
    );
    expect(anonymous.status).toBe(401);

    const player = await register('join-preview-2');
    const wrong = await joinPreview(
      new Request('http://localhost/api/parties/join?code=ABCDEFGH', {
        headers: { cookie: cookieFor(player.uid).cookie },
      }),
    );
    expect(wrong.status).toBe(404);

    const gm = await register('join-preview-gm-2');
    const party = await makeParty(gm.uid, gm.displayName);
    const issued = await issueInvite(party.id, gm.uid);
    if (!issued.ok) throw new Error('invite failed');
    const own = await joinPreview(
      new Request(
        `http://localhost/api/parties/join?code=${encodeURIComponent(issued.code)}`,
        { headers: { cookie: cookieFor(gm.uid).cookie } },
      ),
    );
    expect(own.status).toBe(200);
    expect(await own.json()).toMatchObject({ alreadyMember: true });
  });

  it('без сессии — 401, неверный код — одинаковый 404', async () => {
    const anonymous = await postJoin({ code: 'ABCDEFGH' });
    expect(anonymous.status).toBe(401);

    const player = await register('join-player-1');
    const wrong = await postJoin(
      { code: 'ABCDEFGH' },
      cookieFor(player.uid).cookie,
    );
    expect(wrong.status).toBe(404);
    expect(await wrong.json()).toMatchObject({
      success: false,
      reason: 'not_found',
    });

    const short = await postJoin({ code: 'BAD' }, cookieFor(player.uid).cookie);
    expect(short.status).toBe(404);
    expect(await short.json()).toMatchObject({ reason: 'not_found' });
  });

  it('вступает по коду, повтор идемпотентен, мастер уже участник', async () => {
    const gm = await register('join-gm-1');
    const player = await register('join-player-2');
    const party = await makeParty(gm.uid, gm.displayName);
    const issued = await issueInvite(party.id, gm.uid);
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    const first = await postJoin(
      { code: issued.code },
      cookieFor(player.uid).cookie,
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      success: true,
      partyId: party.id,
      alreadyMember: false,
    });

    const second = await postJoin(
      { code: issued.code },
      cookieFor(player.uid).cookie,
    );
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({
      success: true,
      partyId: party.id,
      alreadyMember: true,
    });

    const own = await postJoin({ code: issued.code }, cookieFor(gm.uid).cookie);
    expect(own.status).toBe(200);
    expect(await own.json()).toMatchObject({ alreadyMember: true });
  });

  it('не принимает прежний случайный общий код', async () => {
    const gm = await register('join-old-gm');
    const player = await register('join-old-player');
    const party = await makeParty(gm.uid, gm.displayName);
    const oldCode = 'ABCD2345';
    const oldHash = await hashInviteCode(oldCode);
    await updateParty(party.id, (current) => ({
      ...current,
      invite: {
        hash: oldHash,
        createdAt: new Date(NOW).toISOString(),
        expiresAt: new Date(NOW + 7 * 86_400_000).toISOString(),
        uses: 0,
        maxUses: 50,
      },
    }));

    // Хэш записи совпадает с хэшем кода, но запись не производная от стола:
    // превью и вступление отвечают так же, как на несуществующий код.
    const preview = await joinPreview(
      new Request(
        `http://localhost/api/parties/join?code=${encodeURIComponent(oldCode)}`,
        { headers: { cookie: cookieFor(player.uid).cookie } },
      ),
    );
    expect(preview.status).toBe(404);

    const joined = await postJoin(
      { code: oldCode },
      cookieFor(player.uid).cookie,
    );
    expect(joined.status).toBe(404);
    expect(await joined.json()).toMatchObject({
      success: false,
      reason: 'not_found',
    });

    const after = (await readPartyRecord(party.id))!;
    expect(after.invite?.uses).toBe(0);
    expect(after.members).toHaveLength(party.members.length);
  });

  it('после 10 попыток отвечает 429 с Retry-After', async () => {
    const player = await register('join-player-3');
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await postJoin(
        { code: 'ZZZZZZZZ' },
        cookieFor(player.uid).cookie,
      );
      expect(response.status).toBe(404);
    }

    const limited = await postJoin(
      { code: 'ZZZZZZZZ' },
      cookieFor(player.uid).cookie,
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await limited.json()).toMatchObject({
      reason: 'rate_limited',
    });
  });
});
