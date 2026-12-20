import { stat } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import {
  createNamedInvite,
  findNamedInviteByCode,
  joinPartyByCode,
  listNamedInvites,
  markNamedInviteAccepted,
  PARTY_LIMITS,
  pruneNamedInvites,
  readNamedInvites,
  revokeNamedInvite,
} from '@/lib/parties';
import { getPartyInvitesFile } from '@/lib/storage';

import {
  INVITE_TEST_DAY,
  INVITE_TEST_NOW,
  setupInviteFixtures,
} from '@tests/support/invite-fixtures';

const NOW = INVITE_TEST_NOW;
const DAY = INVITE_TEST_DAY;

const { makeParty } = setupInviteFixtures();

describe('именные приглашения', () => {
  it('выпускает код один раз и хранит только HMAC', async () => {
    const party = await makeParty();
    const created = await createNamedInvite({
      partyId: party.id,
      label: 'Аня',
      nowMs: NOW,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(created.invite).toMatchObject({
      label: 'Аня',
      status: 'pending',
      uses: 0,
      maxUses: 1,
    });

    const stored = await readNamedInvites(party.id);
    expect(stored).toHaveLength(1);
    expect(stored[0].codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(stored)).not.toContain(created.code);
  });

  it('принимается один раз: статус меняется pending → accepted', async () => {
    const party = await makeParty();
    const created = await createNamedInvite({
      partyId: party.id,
      label: 'Аня',
      nowMs: NOW,
    });
    if (!created.ok) throw new Error('invite');

    expect(
      await findNamedInviteByCode(created.code, { nowMs: NOW }),
    ).toMatchObject({ party: { id: party.id } });

    const joined = await joinPartyByCode({
      code: created.code,
      uid: newUid(),
      displayName: 'Аня',
      nowMs: NOW + 1000,
    });
    expect(joined.ok).toBe(true);

    const listed = await listNamedInvites(party.id, { nowMs: NOW + 2000 });
    expect(listed[0]).toMatchObject({ status: 'accepted', uses: 1 });
    expect(listed[0].acceptedAt).toBeTruthy();

    // Второй другой аккаунт по тому же коду уже не вступит.
    const second = await joinPartyByCode({
      code: created.code,
      uid: newUid(),
      displayName: 'Лиза',
      nowMs: NOW + 3000,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.status).toBe(404);
  });

  it('отозванный код не вступает и не считается активным', async () => {
    const party = await makeParty();
    const created = await createNamedInvite({
      partyId: party.id,
      label: 'Аня',
      nowMs: NOW,
    });
    if (!created.ok) throw new Error('invite');

    expect(
      await revokeNamedInvite(party.id, created.invite.id, { nowMs: NOW }),
    ).toEqual({ ok: true, revoked: true });
    expect(await listNamedInvites(party.id, { nowMs: NOW })).toMatchObject([
      { status: 'revoked' },
    ]);
    const join = await joinPartyByCode({
      code: created.code,
      uid: newUid(),
      displayName: 'Аня',
      nowMs: NOW + 1000,
    });
    expect(join.ok).toBe(false);
    if (!join.ok) expect(join.status).toBe(404);
  });

  it('истёкший код не вступает и помечается expired', async () => {
    const party = await makeParty();
    const created = await createNamedInvite({
      partyId: party.id,
      label: 'Аня',
      days: 1,
      nowMs: NOW,
    });
    if (!created.ok) throw new Error('invite');

    expect(
      await findNamedInviteByCode(created.code, { nowMs: NOW + DAY }),
    ).toBeNull();
    const join = await joinPartyByCode({
      code: created.code,
      uid: newUid(),
      displayName: 'Аня',
      nowMs: NOW + DAY,
    });
    expect(join.ok).toBe(false);
    expect(
      await listNamedInvites(party.id, { nowMs: NOW + DAY }),
    ).toMatchObject([{ status: 'expired' }]);
  });

  it('лимит активных приглашений и проверка метки', async () => {
    const party = await makeParty();
    const ids: string[] = [];
    for (let index = 0; index < PARTY_LIMITS.namedInvitesPerParty; index++) {
      const created = await createNamedInvite({
        partyId: party.id,
        label: `Игрок ${index}`,
        nowMs: NOW,
      });
      expect(created.ok).toBe(true);
      if (created.ok) ids.push(created.invite.id);
    }
    const over = await createNamedInvite({
      partyId: party.id,
      label: 'Лишний',
      nowMs: NOW,
    });
    expect(over).toMatchObject({ ok: false, status: 409 });

    const invalid = await createNamedInvite({
      partyId: party.id,
      label: '   ',
      nowMs: NOW,
    });
    expect(invalid).toMatchObject({ ok: false, status: 400 });

    // Отозванная запись ещё лежит в файле (retention 7 дней), но активной не
    // считается и место в лимите освобождает.
    expect(
      await revokeNamedInvite(party.id, ids[0], { nowMs: NOW + 1 }),
    ).toEqual({ ok: true, revoked: true });
    const replacement = await createNamedInvite({
      partyId: party.id,
      label: 'Замена',
      nowMs: NOW + 2,
    });
    expect(replacement.ok).toBe(true);
    expect(await readNamedInvites(party.id)).toHaveLength(
      PARTY_LIMITS.namedInvitesPerParty + 1,
    );
    const listed = await listNamedInvites(party.id, { nowMs: NOW + 3 });
    expect(listed.filter((invite) => invite.status === 'pending')).toHaveLength(
      PARTY_LIMITS.namedInvitesPerParty,
    );
    expect(listed.filter((invite) => invite.status === 'revoked')).toHaveLength(
      1,
    );
  });

  it('хранит терминальные записи 7 дней, потом удаляет', async () => {
    const party = await makeParty();

    // revoked — отсчёт от revokedAt.
    const revoked = await createNamedInvite({
      partyId: party.id,
      label: 'Отозванный',
      nowMs: NOW,
    });
    if (!revoked.ok) throw new Error('invite');
    await revokeNamedInvite(party.id, revoked.invite.id, {
      nowMs: NOW + 3_600_000,
    });

    // accepted — отсчёт от acceptedAt.
    const accepted = await createNamedInvite({
      partyId: party.id,
      label: 'Принятый',
      nowMs: NOW,
    });
    if (!accepted.ok) throw new Error('invite');
    const joined = await joinPartyByCode({
      code: accepted.code,
      uid: newUid(),
      displayName: 'Аня',
      nowMs: NOW + 7_200_000,
    });
    expect(joined.ok).toBe(true);

    // expired — отсчёт от expiresAt.
    const expired = await createNamedInvite({
      partyId: party.id,
      label: 'Истёкший',
      days: 1,
      nowMs: NOW,
    });
    if (!expired.ok) throw new Error('invite');

    // pending не чистится никогда, пока не сменит статус.
    const pending = await createNamedInvite({
      partyId: party.id,
      label: 'Живой',
      days: 30,
      nowMs: NOW + 7_200_000,
    });
    if (!pending.ok) throw new Error('invite');

    const retentionMs = PARTY_LIMITS.namedInviteRetentionDays * DAY;
    // За миллисекунду до истечения retention самого раннего терминального
    // приглашения (revokedAt = NOW + 1 ч) все четыре записи ещё на месте.
    const beforeExpiry = NOW + 3_600_000 + retentionMs - 1;
    const storedBefore = await listNamedInvites(party.id, {
      nowMs: beforeExpiry,
    });
    expect(storedBefore.map((invite) => invite.status)).toEqual([
      'revoked',
      'accepted',
      'expired',
      'pending',
    ]);
    expect(await readNamedInvites(party.id)).toHaveLength(4);

    // Через 8 дней после NOW все терминальные старше 7 дней: revoked
    // (7 д 23 ч), accepted (7 д 22 ч), expired (ровно 7 д) удалены.
    const afterExpiry = NOW + 8 * DAY;
    const storedAfter = await listNamedInvites(party.id, {
      nowMs: afterExpiry,
    });
    expect(storedAfter.map((invite) => invite.id)).toEqual([pending.invite.id]);
    const remaining = await readNamedInvites(party.id);
    expect(remaining.map((invite) => invite.id)).toEqual([pending.invite.id]);
    // Повторная чистка уже ничего не находит.
    expect(await pruneNamedInvites(party.id, { nowMs: afterExpiry })).toBe(0);
  });

  it('prune не переписывает файл, когда чистить нечего', async () => {
    const party = await makeParty();
    const created = await createNamedInvite({
      partyId: party.id,
      label: 'Аня',
      nowMs: NOW,
    });
    if (!created.ok) throw new Error('invite');
    const file = getPartyInvitesFile(party.id);
    expect(file).toBeTruthy();
    const before = await stat(file!);

    await expect(
      pruneNamedInvites(party.id, { nowMs: NOW + 1000 }),
    ).resolves.toBe(0);

    const after = await stat(file!);
    expect(after.ino).toBe(before.ino);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(await readNamedInvites(party.id)).toHaveLength(1);
  });

  it('общий код продолжает работать вместе с именными', async () => {
    const party = await makeParty();
    const created = await createNamedInvite({
      partyId: party.id,
      label: 'Аня',
      nowMs: NOW,
    });
    if (!created.ok) throw new Error('invite');

    // Второй участник по именному коду, затем второй именной код — независимо.
    const first = await joinPartyByCode({
      code: created.code,
      uid: newUid(),
      displayName: 'Аня',
      nowMs: NOW + 1000,
    });
    expect(first.ok).toBe(true);

    const second = await createNamedInvite({
      partyId: party.id,
      label: 'Лиза',
      nowMs: NOW + 2000,
    });
    expect(second.ok).toBe(true);

    const listed = await listNamedInvites(party.id, { nowMs: NOW + 3000 });
    expect(listed).toHaveLength(2);
    expect(listed.map((invite) => invite.status)).toEqual([
      'accepted',
      'pending',
    ]);
  });

  it('markNamedInviteAccepted не трогает отозванный код', async () => {
    const party = await makeParty();
    const created = await createNamedInvite({
      partyId: party.id,
      label: 'Аня',
      nowMs: NOW,
    });
    if (!created.ok) throw new Error('invite');
    await revokeNamedInvite(party.id, created.invite.id, { nowMs: NOW });
    await markNamedInviteAccepted(party.id, created.invite.id, NOW + 1000);
    const stored = await readNamedInvites(party.id);
    expect(stored[0]).toMatchObject({ uses: 0 });
    expect(stored[0].acceptedAt).toBeUndefined();
  });
});
