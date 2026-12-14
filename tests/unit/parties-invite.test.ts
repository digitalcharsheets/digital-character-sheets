import fs from 'fs';

import { beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import {
  findPartyByInviteCode,
  formatInviteCode,
  hashInviteCode,
  issueInvite,
  joinPartyByCode,
  normalizeInviteCode,
  readInviteStatus,
  readPartyRecord,
  revokeInvite,
  updateParty,
} from '@/lib/parties';
import { getPartyFile } from '@/lib/storage';

import {
  INVITE_TEST_DAY,
  INVITE_TEST_NOW,
  setupInviteFixtures,
} from '@tests/support/invite-fixtures';
import { addPartyPlayer } from '@tests/support/party-fixtures';

const NOW = INVITE_TEST_NOW;
const DAY = INVITE_TEST_DAY;

const { state, makeParty } = setupInviteFixtures();
let gmUid = '';
beforeEach(() => {
  gmUid = state.gmUid;
});

describe('код приглашения', () => {
  it('нормализует регистр, дефисы и похожие буквы', () => {
    expect(normalizeInviteCode('abcd-efgh')).toBe('ABCDEFGH');
    expect(formatInviteCode('KSKKXQG4')).toBe('KSKK-XQG4');
    expect(formatInviteCode('kskk-xqg4')).toBe('KSKK-XQG4');
    expect(normalizeInviteCode(' ABCD EFGH ')).toBe('ABCDEFGH');
    expect(normalizeInviteCode('OOOO-IIII')).toBe('00001111');
    expect(normalizeInviteCode('OOOO-LLLL')).toBe('00001111');
    expect(normalizeInviteCode('short')).toBeNull();
    expect(normalizeInviteCode('ABCDEFGU')).toBeNull();
    expect(normalizeInviteCode(42)).toBeNull();

    // Код выпуска сетки — 8 символов Crockford base32; формат проверяем на
    // нормализации, потому что сам выпуск стал детерминированным.
    expect(normalizeInviteCode('abcd 2345')).toBe('ABCD2345');
  });

  it('хранит HMAC, а не код, и не пишет секрет в файл', async () => {
    process.env.DCS_INVITE_KEY = Buffer.alloc(32, 7).toString('base64');
    const party = await makeParty();
    const issued = await issueInvite(party.id, gmUid, { nowMs: NOW });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(issued.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(issued.expiresAt).toBe(new Date(NOW + 7 * DAY).toISOString());
    expect(issued.maxUses).toBe(50);

    const file = fs.readFileSync(getPartyFile(party.id)!, 'utf8');
    expect(file).not.toContain(issued.code);
    const stored = JSON.parse(file) as {
      invite: { hash: string; uses: number; createdAt: string };
    };
    expect(stored.invite.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.invite.uses).toBe(0);
    expect(stored.invite.createdAt).toBe(new Date(NOW).toISOString());

    // Тот же ключ — тот же HMAC; смена ключа инвалидирует старый код.
    expect(await hashInviteCode(issued.code)).toBe(stored.invite.hash);
    const otherKey = Buffer.alloc(32, 8).toString('base64');
    expect(
      await hashInviteCode(issued.code, Buffer.from(otherKey, 'base64')),
    ).not.toBe(stored.invite.hash);
  });
});

describe('issueInvite и доступ', () => {
  it('выдаёт код только мастеру и не даёт приглашать в архив', async () => {
    const party = await makeParty();
    const playerUid = newUid();
    await addPartyPlayer(party.id, playerUid, 'Player');

    expect(await issueInvite(party.id, playerUid)).toMatchObject({
      ok: false,
      status: 403,
      reason: 'gm_required',
    });
    expect(await issueInvite(party.id, newUid())).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await readInviteStatus(party.id, playerUid)).toBeNull();

    const archived = (await updateParty(party.id, (current) => ({
      ...current,
      archivedAt: new Date(NOW).toISOString(),
      archivedBy: gmUid,
    })))!;
    expect(await issueInvite(archived.id, gmUid)).toMatchObject({
      ok: false,
      status: 403,
      reason: 'party_archived',
    });
    expect(await revokeInvite(archived.id, gmUid)).toMatchObject({
      ok: false,
      status: 403,
      reason: 'party_archived',
    });
  });

  it('возвращает статус и восстанавливает выпущенный код', async () => {
    const party = await makeParty();
    const issued = await issueInvite(party.id, gmUid, { nowMs: NOW });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    // Код детерминирован: после перезагрузки его можно показать мастеру,
    // не храня сам код в party.json.
    expect(
      await readInviteStatus(party.id, gmUid, { nowMs: NOW }),
    ).toMatchObject({
      active: true,
      uses: 0,
      maxUses: 50,
      displayable: true,
      code: issued.code,
    });
    expect(await revokeInvite(party.id, gmUid)).toMatchObject({
      ok: true,
      revoked: true,
    });
    expect(await readInviteStatus(party.id, gmUid, { nowMs: NOW })).toEqual({
      active: false,
    });
    expect(await findPartyByInviteCode(issued.code, { nowMs: NOW })).toBeNull();
    expect(await revokeInvite(party.id, gmUid)).toMatchObject({
      ok: true,
      revoked: false,
    });
  });
});

describe('непроизводный общий код', () => {
  it('не показывается и не принимается при вступлении', async () => {
    const party = await makeParty();
    const oldCode = 'ABCD2345';
    const nowIso = new Date(NOW).toISOString();
    const oldHash = await hashInviteCode(oldCode);
    await updateParty(party.id, (current) => ({
      ...current,
      invite: {
        hash: oldHash,
        createdAt: nowIso,
        expiresAt: new Date(NOW + 7 * 86_400_000).toISOString(),
        uses: 0,
        maxUses: 50,
      },
    }));

    const status = await readInviteStatus(party.id, gmUid, { nowMs: NOW });
    expect(status).toMatchObject({ active: true, displayable: false });
    expect(status?.code).toBeUndefined();

    // Хэш записи совпадает с хэшем введённого кода, но не с производной от
    // стола: такой код не открывает стол и не тратит попытки вступления.
    expect(await findPartyByInviteCode(oldCode, { nowMs: NOW })).toBeNull();
    expect(
      await joinPartyByCode({
        code: oldCode,
        uid: newUid(),
        displayName: 'Old',
        nowMs: NOW,
      }),
    ).toMatchObject({ ok: false, status: 404, reason: 'not_found' });
    expect((await readPartyRecord(party.id))!.invite?.uses).toBe(0);
  });
});

describe('вступление по коду', () => {
  it('вступает один раз, повтор идемпотентен и не тратит uses', async () => {
    const party = await makeParty();
    const issued = await issueInvite(party.id, gmUid, { nowMs: NOW });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    const playerUid = newUid();
    const first = await joinPartyByCode({
      code: issued.code,
      uid: playerUid,
      displayName: 'Player',
      nowMs: NOW + 1000,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.alreadyMember).toBe(false);
    expect(first.party.members).toHaveLength(2);
    expect(first.party.members[1]).toMatchObject({
      uid: playerUid,
      role: 'player',
      displayName: 'Player',
    });

    const second = await joinPartyByCode({
      code: issued.code,
      uid: playerUid,
      displayName: 'Player',
      nowMs: NOW + 2000,
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.alreadyMember).toBe(true);
    expect(second.party.members).toHaveLength(2);

    const stored = (await readPartyRecord(party.id))!;
    expect(stored.invite?.uses).toBe(1);
  });

  it('не вступает по истёкшему, исчерпанному и архивному коду', async () => {
    const party = await makeParty();
    const issued = await issueInvite(party.id, gmUid, {
      nowMs: NOW,
      days: 1,
      maxUses: 1,
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(
      await findPartyByInviteCode(issued.code, { nowMs: NOW + 2 * DAY }),
    ).toBeNull();
    expect(
      await joinPartyByCode({
        code: issued.code,
        uid: newUid(),
        displayName: 'Late',
        nowMs: NOW + 2 * DAY,
      }),
    ).toMatchObject({ ok: false, status: 404, reason: 'not_found' });

    const first = await joinPartyByCode({
      code: issued.code,
      uid: newUid(),
      displayName: 'First',
      nowMs: NOW + 1000,
    });
    expect(first.ok).toBe(true);
    expect(
      await joinPartyByCode({
        code: issued.code,
        uid: newUid(),
        displayName: 'Second',
        nowMs: NOW + 2000,
      }),
    ).toMatchObject({ ok: false, status: 404, reason: 'not_found' });

    const fresh = await issueInvite(party.id, gmUid, { nowMs: NOW });
    expect(fresh.ok).toBe(true);
    if (!fresh.ok) return;
    await updateParty(party.id, (current) => ({
      ...current,
      archivedAt: new Date(NOW).toISOString(),
      archivedBy: gmUid,
    }));
    expect(
      await joinPartyByCode({
        code: fresh.code,
        uid: newUid(),
        displayName: 'Archived',
        nowMs: NOW,
      }),
    ).toMatchObject({ ok: false, status: 404, reason: 'not_found' });
  });

  it('код жив до последней миллисекунды и гаснет ровно в expiresAt', async () => {
    const party = await makeParty();
    const issued = await issueInvite(party.id, gmUid, { nowMs: NOW, days: 1 });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;

    expect(
      await findPartyByInviteCode(issued.code, { nowMs: NOW + DAY - 1 }),
    ).not.toBeNull();
    expect(
      await findPartyByInviteCode(issued.code, { nowMs: NOW + DAY }),
    ).toBeNull();
  });
});
