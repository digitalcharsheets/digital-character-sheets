import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { readPartyRecord, updateParty } from '@/lib/parties/store';
import { sweepPartyRecords } from '@/lib/parties/sweep';

import { removeDir, useTempDataDir } from '@tests/support';
import { createPartyWithPlayer } from '@tests/support/party-fixtures';

/**
 * Startup sweep столов: просроченный инвайт снимается один раз, повторный
 * прогон ничего не меняет, версия стола не двигается, живой инвайт цел.
 * Висячие гранты снимает нормализация записи — это проверяется отдельно.
 */

const PAST = '2026-01-01T00:00:00.000Z';
const NOW = Date.parse('2026-06-01T12:00:00.000Z');

let dataDir: string;
let party: PartyRecordV1;

beforeEach(async () => {
  dataDir = useTempDataDir();
  party = await createPartyWithPlayer({ playerUid: newUid() });
});

afterEach(() => {
  removeDir(dataDir);
});

async function withExpiredInvite(): Promise<PartyRecordV1> {
  const updated = await updateParty(
    party.id,
    (current) => ({
      ...current,
      invite: {
        hash: 'a'.repeat(64),
        createdAt: PAST,
        expiresAt: PAST,
        uses: 0,
        maxUses: 5,
      },
    }),
    { keepRevision: true },
  );
  return updated!;
}

describe('sweepPartyRecords', () => {
  it('снимает истёкший инвайт один раз', async () => {
    const before = await withExpiredInvite();
    const report = await sweepPartyRecords(NOW);

    expect(report).toMatchObject({
      parties: 1,
      expiredInvites: 1,
      issues: [],
    });

    const after = (await readPartyRecord(party.id))!;
    expect(after.invite).toBeNull();
    // Уборка — не активность партии: rev и updatedAt не сдвинулись.
    expect(after.rev).toBe(before.rev);
    expect(after.updatedAt).toBe(before.updatedAt);
  });

  it('идемпотентен: повторный прогон ничего не находит', async () => {
    await withExpiredInvite();
    await sweepPartyRecords(NOW);
    const second = await sweepPartyRecords(NOW);

    expect(second).toMatchObject({
      parties: 1,
      expiredInvites: 0,
      issues: [],
    });
  });

  it('живой инвайт не трогает', async () => {
    const updated = await updateParty(
      party.id,
      (current) => ({
        ...current,
        invite: {
          hash: 'b'.repeat(64),
          createdAt: PAST,
          expiresAt: '2026-12-31T00:00:00.000Z',
          uses: 0,
          maxUses: 5,
        },
      }),
      { keepRevision: true },
    );
    const report = await sweepPartyRecords(NOW);

    expect(report.expiredInvites).toBe(0);
    const after = (await readPartyRecord(party.id))!;
    expect(after.invite).not.toBeNull();
    expect(updated!.invite).not.toBeNull();
  });

  it('висячий грант не доживает до записи: его отсекает нормализация', async () => {
    const saved = await updateParty(
      party.id,
      (current) => ({
        ...current,
        grants: [
          ...current.grants,
          {
            id: 'g_0123456789',
            memberId: 'm_0123456789',
            characterId: 'char-ghost',
            mode: 'sheet',
            permissions: {
              notes: false,
              sheetNotes: false,
              backstory: false,
              quests: true,
            },
            kind: 'pc',
            active: false,
            visibleToPlayers: false,
            updatedAt: PAST,
          },
        ],
      }),
      { keepRevision: true },
    );

    expect(
      saved!.grants.some((grant) => grant.memberId === 'm_0123456789'),
    ).toBe(false);
    expect(await sweepPartyRecords(NOW)).toMatchObject({ issues: [] });
  });
});
