import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { updateUserProfile } from '@/lib/identity/account/profile';
import { readPartyRecord } from '@/lib/parties';

import { removeDir, useTempDataDir } from '@tests/support';
import { cookieFor } from '@tests/support/character-flows';
import {
  createDisplayScene,
  createPartyWithDisplayGrants,
  issueDisplayToken,
  requestDisplay,
} from '@tests/support/party-display-grants';

/**
 * Живое имя участника на экране игроков: смена displayName в профиле меняет
 * memberName карточки и ETag публичного payload, не переписывая снимок в
 * party.json (ТВ получает новое имя на следующем опросе, а не 304).
 */

let dataDir: string;
let setup: Awaited<ReturnType<typeof createPartyWithDisplayGrants>> | undefined;
let gmCookie: string;

interface DisplayBody {
  success: boolean;
  display: {
    partyCards: Array<{
      memberId: string;
      characterId: string;
      memberName: string;
      characterName: string;
    }>;
  };
}

beforeEach(async () => {
  dataDir = useTempDataDir();
  setup = await createPartyWithDisplayGrants('display-member-name');
  gmCookie = cookieFor(setup.gm.uid).cookie;
});

afterEach(() => {
  removeDir(dataDir);
  setup = undefined;
});

describe('GET /api/display/<token>: имя участника из профиля', () => {
  it('после смены displayName меняет memberName и ETag, не переписывая party.json', async () => {
    const current = setup!;
    await createDisplayScene(current.party, current.gm.uid);
    const token = await issueDisplayToken(current.party.id, gmCookie);

    const first = await requestDisplay(token);
    expect(first.status).toBe(200);
    const etag1 = first.headers.get('etag');
    expect(etag1).toBeTruthy();
    const body1 = (await first.json()) as DisplayBody;
    const memberA = current.party.members.find(
      (member) => member.uid === current.playerA.uid,
    )!;
    const before = body1.display.partyCards.find(
      (card) => card.memberId === memberA.id,
    )!;
    expect(before.memberName).toBeTruthy();
    expect(memberA.displayName).not.toBe('Новое имя');

    // Игрок меняет имя в профиле — это пишет только user.json.
    const updated = await updateUserProfile(
      current.playerA.uid,
      current.playerA.username,
      '  Новое имя  ',
    );
    expect(updated.success).toBe(true);

    // ТВ опрашивает с прежним ETag: тело обязано измениться (200), а не 304.
    const second = await requestDisplay(token, {
      'If-None-Match': etag1!,
    });
    expect(second.status).toBe(200);
    const etag2 = second.headers.get('etag');
    expect(etag2).toBeTruthy();
    expect(etag2).not.toBe(etag1);
    const body2 = (await second.json()) as DisplayBody;
    expect(
      body2.display.partyCards.find((card) => card.memberId === memberA.id)
        ?.memberName,
    ).toBe('Новое имя');
    // Остальные карточки не изменились.
    expect(
      body2.display.partyCards
        .filter((card) => card.memberId !== memberA.id)
        .map((card) => card.memberName)
        .sort(),
    ).toEqual(
      body1.display.partyCards
        .filter((card) => card.memberId !== memberA.id)
        .map((card) => card.memberName)
        .sort(),
    );
    // Снимок в party.json прежний: профиль — источник истины, стол не пишем.
    const stored = (await readPartyRecord(current.party.id))!;
    expect(
      stored.members.find((member) => member.uid === current.playerA.uid)
        ?.displayName,
    ).toBe(memberA.displayName);
    // С новым ETag — штатный 304.
    const third = await requestDisplay(token, {
      'If-None-Match': etag2!,
    });
    expect(third.status).toBe(304);
  });
});
