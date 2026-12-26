import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PUT as displayViewPut } from '@/app/api/parties/[id]/display-view/route';
import {
  archiveParty,
  createPartyScene,
  createSession,
  deleteParty,
  updateParty,
  updatePartyScene,
} from '@/lib/parties';

import { useTempDataDir } from '@tests/support';
import {
  expectDisplayGoneAndClosed,
  expectDisplayReady,
  expectSseChanged,
  setupDisplaySse,
} from '@tests/support/display-sse';
import { jsonRequest } from '@tests/support/http';
import { requestDisplay } from '@tests/support/party-display-grants';
import { paramsFor, partyUrl } from '@tests/support/party-http';

interface DisplayBody {
  party: { name: string };
  view: string | null;
}

let fixture: Awaited<ReturnType<typeof setupDisplaySse>>;

beforeEach(async () => {
  fixture = await setupDisplaySse('display-sse-party', useTempDataDir());
});

afterEach(async () => {
  await fixture.cleanup();
});

async function readDisplay(): Promise<DisplayBody> {
  const response = await requestDisplay(fixture.token);
  expect(response.status).toBe(200);
  const body = (await response.json()) as { display: DisplayBody };
  return body.display;
}

describe('SSE: источники данных стола', () => {
  it('имя стола, сцена, GM-RUN, журнал и view override дают changed', async () => {
    const stream = await fixture.open();
    await expectDisplayReady(stream.probe);
    const party = fixture.setup.party;
    const gmUid = fixture.setup.gm.uid;

    await updateParty(party.id, (current) => ({
      ...current,
      name: 'Новое имя',
    }));
    await expectSseChanged(stream.probe);
    expect((await readDisplay()).party.name).toBe('Новое имя');

    const scene = await createPartyScene(party, gmUid, { name: 'Сцена 2' });
    await expectSseChanged(stream.probe);

    await updatePartyScene(
      party,
      gmUid,
      scene.id,
      {
        tokens: [
          {
            id: 'tk_AAAAAAAAAA',
            kind: 'enemy',
            label: 'Гоблин',
            x: 2,
            y: 2,
            size: 1,
            visible: true,
            showHp: false,
          },
        ],
      },
      1,
    );
    await expectSseChanged(stream.probe);

    await createSession(party, gmUid, {
      title: 'Сессия 1',
      date: '2026-01-01',
      attendance: [],
    });
    await expectSseChanged(stream.probe);

    const viewResponse = await displayViewPut(
      jsonRequest(
        partyUrl(party.id, '/display-view'),
        'PUT',
        { view: 'flat' },
        { cookie: fixture.setup.gmCookie },
      ),
      paramsFor(party.id),
    );
    expect(viewResponse.status).toBe(200);
    await expectSseChanged(stream.probe);
    expect((await readDisplay()).view).toBe('flat');
  });

  it('архивация стола закрывает поток с gone', async () => {
    const stream = await fixture.open();
    await expectDisplayReady(stream.probe);
    const archived = await archiveParty(
      fixture.setup.party.id,
      fixture.setup.gm.uid,
    );
    expect(archived.ok).toBe(true);
    await expectDisplayGoneAndClosed(stream.probe);
  });

  it('удаление стола закрывает поток с gone', async () => {
    const stream = await fixture.open();
    await expectDisplayReady(stream.probe);
    const deleted = await deleteParty(
      fixture.setup.party.id,
      fixture.setup.gm.uid,
    );
    expect(deleted.ok).toBe(true);
    await expectDisplayGoneAndClosed(stream.probe);
  });
});
