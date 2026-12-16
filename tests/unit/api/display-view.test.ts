import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  GET as getView,
  PUT as putView,
} from '@/app/api/parties/[id]/display-view/route';
import { getDisplayViewOverride, setDisplayViewOverride } from '@/lib/display';
import { readPartyRecord, updateParty } from '@/lib/parties';

import { removeDir, useTempDataDir } from '@tests/support';
import { jsonRequest, req } from '@tests/support/http';
import {
  createDisplayScene,
  issueDisplayToken,
  requestDisplay,
} from '@tests/support/party-display-grants';
import { paramsFor, partyUrl, setupParty } from '@tests/support/party-http';

/**
 * Переопределение вида ТВ из экрана ведения: только ГМ, только память
 * процесса, `null` возвращает управление ТВ; значение входит в display
 * payload и ETag, поэтому ТВ получает его следующим опросом.
 */
let dataDir: string;
let setup: Awaited<ReturnType<typeof setupParty>>;

beforeEach(async () => {
  dataDir = useTempDataDir();
  setup = await setupParty('display-view');
});

afterEach(() => {
  setDisplayViewOverride(setup.party.id, null);
  removeDir(dataDir);
});

const url = () => partyUrl(setup.party.id, '/display-view');

describe('/api/parties/[id]/display-view', () => {
  it('ГМ читает, пушит и снимает вид; значение видят payload и ETag', async () => {
    await createDisplayScene(setup.party, setup.gm.uid);
    const token = await issueDisplayToken(setup.party.id, setup.gmCookie);
    const before = await requestDisplay(token);
    expect(before.status).toBe(200);
    expect(
      ((await before.json()) as { display: { view: unknown } }).display.view,
    ).toBeNull();
    const etagBefore = before.headers.get('etag');

    const initial = await getView(
      req(url(), 'GET', { cookie: setup.gmCookie }),
      paramsFor(setup.party.id),
    );
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({ view: null });

    const push = await putView(
      jsonRequest(url(), 'PUT', { view: 'skew' }, { cookie: setup.gmCookie }),
      paramsFor(setup.party.id),
    );
    expect(push.status).toBe(200);
    expect(await push.json()).toMatchObject({ success: true, view: 'skew' });

    const after = await requestDisplay(token, {
      'if-none-match': etagBefore!,
    });
    expect(after.status).toBe(200);
    expect(after.headers.get('etag')).not.toBe(etagBefore);
    expect(
      ((await after.json()) as { display: { view: unknown } }).display.view,
    ).toBe('skew');

    const read = await getView(
      req(url(), 'GET', { cookie: setup.gmCookie }),
      paramsFor(setup.party.id),
    );
    expect(await read.json()).toMatchObject({ view: 'skew' });

    const clear = await putView(
      jsonRequest(url(), 'PUT', { view: null }, { cookie: setup.gmCookie }),
      paramsFor(setup.party.id),
    );
    expect(clear.status).toBe(200);
    expect(await clear.json()).toMatchObject({ view: null });
    const cleared = await requestDisplay(token);
    expect(
      ((await cleared.json()) as { display: { view: unknown } }).display.view,
    ).toBeNull();
  });

  it('игроку и постороннему переопределение недоступно', async () => {
    const player = await getView(
      req(url(), 'GET', { cookie: setup.playerCookie }),
      paramsFor(setup.party.id),
    );
    expect(player.status).toBe(403);
    const put = await putView(
      jsonRequest(
        url(),
        'PUT',
        { view: 'flat' },
        { cookie: setup.playerCookie },
      ),
      paramsFor(setup.party.id),
    );
    expect(put.status).toBe(403);
    expect(await put.json()).toMatchObject({ reason: 'gm_required' });
  });

  it('архивный стол read-only; неизвестный вид отклоняется', async () => {
    await updateParty(setup.party.id, (record) => ({
      ...record,
      archivedAt: '2026-12-16T00:00:00.000Z',
    }));
    const archived = await putView(
      jsonRequest(url(), 'PUT', { view: 'flat' }, { cookie: setup.gmCookie }),
      paramsFor(setup.party.id),
    );
    expect(archived.status).toBe(403);
    expect(await archived.json()).toMatchObject({ reason: 'party_archived' });

    // Вернуть активный стол для проверки валидации.
    await updateParty(setup.party.id, (record) => {
      const { archivedAt: _archived, ...rest } = record;
      return rest;
    });
    for (const body of [{}, { view: 'isometric' }, { view: 1 }]) {
      const bad = await putView(
        jsonRequest(url(), 'PUT', body, { cookie: setup.gmCookie }),
        paramsFor(setup.party.id),
      );
      expect(bad.status).toBe(400);
      expect(await bad.json()).toMatchObject({ reason: 'invalid_payload' });
    }
    expect((await readPartyRecord(setup.party.id))!.archivedAt).toBeUndefined();
  });
});

describe('in-memory override store', () => {
  it('живёт вне данных стола и истекает по TTL', () => {
    setDisplayViewOverride('p_AAAAAAAAAA', 'diorama', 1000);
    expect(getDisplayViewOverride('p_AAAAAAAAAA', 2000)).toBe('diorama');
    expect(
      getDisplayViewOverride('p_AAAAAAAAAA', 1000 + 12 * 3600 * 1000 + 1),
    ).toBeNull();
    setDisplayViewOverride('p_AAAAAAAAAA', null);
    expect(getDisplayViewOverride('p_AAAAAAAAAA')).toBeNull();
  });
});
