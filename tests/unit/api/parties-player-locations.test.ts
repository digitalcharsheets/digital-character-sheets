import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as visibleLocation } from '@/app/api/parties/[id]/locations/visible/[locationId]/route';
import { GET as visibleScene } from '@/app/api/parties/[id]/scenes/visible/[sceneId]/route';
import { GET as visibleList } from '@/app/api/parties/[id]/scenes/visible/route';
import {
  createChapter,
  createLocation,
  createPartyScene,
  getPartyScene,
  placeScene,
  updateLocation,
  updatePartyScene,
  type PartyRecordV1,
} from '@/lib/parties';

import { removeDir, useTempDataDir } from '@tests/support';
import { req } from '@tests/support/http';
import {
  paramsFor,
  partyUrl,
  sceneParams,
  setupParty,
} from '@tests/support/party-http';

/**
 * ─── LANDMARK: PLAYER LOCATIONS API ───────────────────────────────────────
 * Локации игрока (party v5): открытые флагом `visibleToPlayers`, композитная
 * карта всех сцен локации без токенов/порталов/инициативы/uid. Сцена из
 * открытой локации доступна для просмотра даже со скрытым собственным
 * флагом; скрытая/чужая локация отвечает тем же 404.
 */

let dataDir: string;
let party: PartyRecordV1;
let gm: { uid: string };
let player: { uid: string };
let gmCookie: string;
let playerCookie: string;
let openLocationId: string;
let hiddenLocationId: string;
let towerId: string;
let hallId: string;
let looseSceneId: string;

const TOWER_TOKENS = [
  {
    id: 'tk_AAAAAAAAAA',
    kind: 'enemy' as const,
    label: 'Страж башни',
    x: 2,
    y: 3,
    size: 1,
    visible: true,
    showHp: true,
  },
  {
    id: 'tk_BBBBBBBBBB',
    kind: 'enemy' as const,
    label: 'Скрытый маг',
    x: 6,
    y: 6,
    size: 1,
    visible: false,
    showHp: true,
  },
];

const PRIMITIVES = [
  {
    id: 'sp_AAAA000001',
    kind: 'rect' as const,
    role: 'floor' as const,
    opacity: 1,
    x: 1,
    y: 1,
    w: 8,
    h: 6,
  },
];

beforeEach(async () => {
  dataDir = useTempDataDir();
  const setup = await setupParty('player-locations');
  party = setup.party;
  gm = setup.gm;
  player = setup.player;
  gmCookie = setup.gmCookie;
  playerCookie = setup.playerCookie;

  const chapter = await createChapter(party, gm.uid, { name: 'Глава' });
  const open = await createLocation(party, gm.uid, {
    chapterId: chapter.chapter.id,
    name: 'Открытая локация',
    cols: 48,
    rows: 32,
    visibleToPlayers: true,
  });
  openLocationId = open.location.id;
  const hidden = await createLocation(party, gm.uid, {
    chapterId: chapter.chapter.id,
    name: 'Скрытая локация',
    visibleToPlayers: false,
  });
  hiddenLocationId = hidden.location.id;

  const tower = await createPartyScene(party, gm.uid, { name: 'Башня' });
  towerId = tower.id;
  await updatePartyScene(
    party,
    gm.uid,
    towerId,
    {
      primitives: PRIMITIVES,
      tokens: TOWER_TOKENS,
      // Сцена скрыта поодиночке, но лежит в открытой локации: композит
      // показывает её, а клик по области открывает просмотр.
      visibleToPlayers: false,
    },
    1,
  );
  const hall = await createPartyScene(party, gm.uid, { name: 'Зал' });
  hallId = hall.id;
  await updatePartyScene(
    party,
    gm.uid,
    hallId,
    { primitives: PRIMITIVES, visibleToPlayers: true },
    1,
  );
  const loose = await createPartyScene(party, gm.uid, { name: 'Одиночная' });
  looseSceneId = loose.id;
  await updatePartyScene(
    party,
    gm.uid,
    looseSceneId,
    { primitives: PRIMITIVES, visibleToPlayers: true },
    1,
  );
  const fresh = (await import('@/lib/parties')).readPartyRecord;
  const current = (await fresh(party.id))!;
  await placeScene(current, gm.uid, towerId, {
    kind: 'location',
    locationId: openLocationId,
    x: 0,
    y: 0,
  });
  const afterTower = (await fresh(party.id))!;
  await placeScene(afterTower, gm.uid, hallId, {
    kind: 'location',
    locationId: openLocationId,
    x: 24,
    y: 0,
  });
  party = (await fresh(party.id))!;
});

afterEach(() => {
  removeDir(dataDir);
});

async function readList(cookie: string) {
  return visibleList(
    req(partyUrl(party.id, '/scenes/visible'), 'GET', { cookie }),
    paramsFor(party.id),
  );
}

async function readLocation(cookie: string, locationId: string) {
  return visibleLocation(
    req(partyUrl(party.id, `/locations/visible/${locationId}`), 'GET', {
      cookie,
    }),
    { params: Promise.resolve({ id: party.id, locationId }) },
  );
}

async function readScene(cookie: string, sceneId: string) {
  return visibleScene(
    req(partyUrl(party.id, `/scenes/visible/${sceneId}`), 'GET', { cookie }),
    sceneParams(party.id, sceneId),
  );
}

describe('GET /api/parties/[id]/scenes/visible: локации', () => {
  it('отдаёт только открытые локации; скрытая и её id не утекают', async () => {
    const response = await readList(playerCookie);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.locations).toEqual([
      {
        id: openLocationId,
        name: 'Открытая локация',
        cols: 48,
        rows: 32,
        grid: { unit: 'm', size: 1 },
        background: 'stone-dark',
        sceneCount: 2,
      },
    ]);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(hiddenLocationId);
    expect(serialized).not.toContain('Скрытая локация');
    expect(serialized).not.toContain('tk_AAAAAAAAAA');
    expect(serialized).not.toContain('Страж башни');
    expect(serialized).not.toContain(gm.uid);
  });

  it('сцена открытой локации доступна, даже если скрыта поодиночке; токенов нет', async () => {
    const response = await readScene(playerCookie, towerId);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.scene).toMatchObject({ id: towerId, name: 'Башня' });
    expect(body.scene.tokens).toEqual([]);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('Страж башни');
    expect(serialized).not.toContain('Скрытый маг');
    expect(serialized).not.toContain('tk_AAAAAAAAAA');
    expect(serialized).not.toContain('tk_BBBBBBBBBB');
  });

  it('сцена вне открытых локаций по-прежнему 404 для скрытого флага', async () => {
    const loose = await createPartyScene(party, gm.uid, { name: 'Тайная' });
    expect((await readScene(playerCookie, loose.id)).status).toBe(404);
  });
});

describe('GET /api/parties/[id]/locations/visible/[locationId]', () => {
  it('композитная карта: все сцены локации, только примитивы и позиции', async () => {
    const response = await readLocation(playerCookie, openLocationId);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.location).toMatchObject({
      id: openLocationId,
      name: 'Открытая локация',
      cols: 48,
      rows: 32,
      grid: { unit: 'm', size: 1 },
      background: 'stone-dark',
    });
    expect(
      body.location.scenes.map(
        (scene: { id: string; x: number; y: number }) => [
          scene.id,
          scene.x,
          scene.y,
        ],
      ),
    ).toEqual([
      [towerId, 0, 0],
      [hallId, 24, 0],
    ]);
    const tower = body.location.scenes[0];
    expect(tower.name).toBe('Башня');
    expect(tower.primitives).toHaveLength(1);
    expect(tower.primitives[0]).toMatchObject({ kind: 'rect', role: 'floor' });
    // Токенов/порталов/инициативы/uid нет ни в одном узле.
    const serialized = JSON.stringify(body);
    for (const forbidden of [
      'tokens',
      'portals',
      'initiative',
      'visibleToPlayers',
      'tk_AAAAAAAAAA',
      'tk_BBBBBBBBBB',
      'Страж башни',
      'Скрытый маг',
      gm.uid,
      player.uid,
    ]) {
      expect(serialized, forbidden).not.toContain(forbidden);
    }
  });

  it('скрытая, неизвестная и чужая локация — одинаковый 404; без сессии 401', async () => {
    expect((await readLocation(playerCookie, hiddenLocationId)).status).toBe(
      404,
    );
    expect((await readLocation(playerCookie, 'loc_ZZZZZZZZZZ')).status).toBe(
      404,
    );
    const anonymous = await visibleLocation(
      req(partyUrl(party.id, `/locations/visible/${openLocationId}`), 'GET'),
      { params: Promise.resolve({ id: party.id, locationId: openLocationId }) },
    );
    expect(anonymous.status).toBe(401);
  });

  it('тумблер видимости меняет список и доступ к карте', async () => {
    const fresh = (await import('@/lib/parties')).readPartyRecord;
    const current = (await fresh(party.id))!;
    await updateLocation(current, gm.uid, hiddenLocationId, {
      visibleToPlayers: true,
    });
    const listed = await (await readList(playerCookie)).json();
    expect(
      listed.locations.map((location: { id: string }) => location.id).sort(),
    ).toEqual([openLocationId, hiddenLocationId].sort());
    expect((await readLocation(playerCookie, hiddenLocationId)).status).toBe(
      200,
    );

    const next = (await fresh(party.id))!;
    await updateLocation(next, gm.uid, hiddenLocationId, {
      visibleToPlayers: false,
    });
    expect((await readLocation(playerCookie, hiddenLocationId)).status).toBe(
      404,
    );
    expect((await getPartyScene(party, gm.uid, towerId)).visibleToPlayers).toBe(
      false,
    );
    expect(gmCookie).toBeTruthy();
  });
});
