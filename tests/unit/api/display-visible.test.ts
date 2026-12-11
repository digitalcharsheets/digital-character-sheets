import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as memberDisplay } from '@/app/api/parties/[id]/display/visible/route';
import { issuePartyDisplay, revokePartyDisplay } from '@/lib/parties/display';

import { removeDir, useTempDataDir } from '@tests/support';
import { req } from '@tests/support/http';
import { paramsFor, partyUrl, setupParty } from '@tests/support/party-http';

/**
 * Ссылка на ТВ глазами игрока: вкладка «Сцены» показывает кнопку, пока мастер
 * не отозвал ссылку. Управление ссылкой остаётся GM-only.
 */

let dataDir: string;
let setup: Awaited<ReturnType<typeof setupParty>>;

beforeEach(async () => {
  dataDir = useTempDataDir();
  setup = await setupParty('display-visible');
});

afterEach(() => {
  removeDir(dataDir);
});

async function readAs(cookie: string) {
  return memberDisplay(
    req(partyUrl(setup.party.id, '/display/visible'), 'GET', { cookie }),
    paramsFor(setup.party.id),
  );
}

describe('GET /api/parties/[id]/display/visible', () => {
  it('игрок видит путь активной ссылки, пока она не отозвана', async () => {
    const issued = await issuePartyDisplay(setup.party, setup.gm.uid, {});
    const response = await readAs(setup.playerCookie);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.display).toMatchObject({
      active: true,
      displayable: true,
      path: issued.path,
    });

    await revokePartyDisplay(setup.party, setup.gm.uid);
    const after = await readAs(setup.playerCookie);
    expect((await after.json()).display).toEqual({ active: false });
  });

  it('без сессии — 401; чужой стол — 404', async () => {
    const anonymous = await memberDisplay(
      req(partyUrl(setup.party.id, '/display/visible'), 'GET'),
      paramsFor(setup.party.id),
    );
    expect(anonymous.status).toBe(401);

    const other = await setupParty('display-visible-other');
    const foreign = await memberDisplay(
      req(partyUrl(setup.party.id, '/display/visible'), 'GET', {
        cookie: other.playerCookie,
      }),
      paramsFor(setup.party.id),
    );
    expect(foreign.status).toBe(404);
  });
});
