import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import { joinPartyByCode } from '@/lib/parties/invites';
import { PARTY_LIMITS } from '@/lib/parties/limits';
import {
  createNamedInvite,
  findNamedInviteByCode,
  listNamedInvites,
  markNamedInviteAccepted,
  readNamedInvites,
  revokeNamedInvite,
} from '@/lib/parties/named-invites';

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
    for (let index = 0; index < PARTY_LIMITS.namedInvitesPerParty; index++) {
      const created = await createNamedInvite({
        partyId: party.id,
        label: `Игрок ${index}`,
        nowMs: NOW,
      });
      expect(created.ok).toBe(true);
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
