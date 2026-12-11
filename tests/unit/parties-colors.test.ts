import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { avatarColor } from '@/lib/avatar';
import { resolveMemberColor } from '@/lib/parties/access';
import { resolveMemberViews } from '@/lib/parties/views';

import { removeDir, useTempDataDir } from '@tests/support';
import { setupParty } from '@tests/support/party-http';

/**
 * D45: цвет личности считается только из логина — профиль, участники, ТВ и
 * PC-токен должны получать один и тот же hex. Наружу уходит цвет, не uid/логин.
 */

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

describe('единый цвет личности', () => {
  it('у всех участников цвет профиля, а не displayName/memberId', async () => {
    const setup = await setupParty('colors');
    const views = await resolveMemberViews(setup.party.members);
    const byId = new Map(views.map((view) => [view.id, view]));
    expect(byId.get(setup.party.members[0].id)?.color).toBe(
      avatarColor(setup.gm.username),
    );
    expect(byId.get(setup.party.members[1].id)?.color).toBe(
      avatarColor(setup.player.username),
    );
    for (const member of setup.party.members) {
      const color = await resolveMemberColor(member);
      expect(byId.get(member.id)?.color).toBe(color);
      expect(color).toMatch(/^#[0-9A-F]{6}$/);
      expect(views[0]).toBeDefined();
    }
    // Цвет — не секрет: uid в ответ не попадает (displayName может совпадать
    // с логином, если профиль так назван).
    expect(JSON.stringify(views)).not.toContain(setup.gm.uid);
  });
});
