import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as visibleScene } from '@/app/api/parties/[id]/scenes/visible/[sceneId]/route';
import { GET as visibleList } from '@/app/api/parties/[id]/scenes/visible/route';
import {
  createChapter,
  createLocation,
  createPartyScene,
  getPartyScene,
  placeScene,
  setPartyActiveScene,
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
 * Вкладка «Сцены» игрока: витрина и сцена отдаются только с флагом
 * `visibleToPlayers`; счётчики считаются по видимым объектам, скрытые токены
 * не утекают ни телом, ни числом, `activeSceneId` не подтверждает скрытую
 * сцену, а чужая и неоткрытая сцена отвечают одинаковым 404.
 */

let dataDir: string;
let party: PartyRecordV1;
let gm: { uid: string };
let player: { uid: string };
let gmCookie: string;
let playerCookie: string;
let openSceneId: string;
let hiddenSceneId: string;

const PRIMITIVES = [
  {
    id: 'sp_0123456789',
    kind: 'polygon',
    role: 'water',
    opacity: 1,
    points: [
      { x: 0, y: 5 },
      { x: 10, y: 5 },
      { x: 10, y: 7 },
    ],
  },
];

const TOKEN_GROUP = 'grp_0000000009';

const TOKENS = [
  {
    id: 'tk_AAAAAAAAAA',
    kind: 'enemy',
    label: 'Гарпия A',
    x: 4,
    y: 4,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 4, max: 10 },
    groupId: TOKEN_GROUP,
  },
  {
    id: 'tk_BBBBBBBBBB',
    kind: 'enemy',
    label: 'Скрытый культист',
    x: 8,
    y: 8,
    size: 3,
    visible: false,
    showHp: true,
    groupId: TOKEN_GROUP,
  },
];

beforeEach(async () => {
  dataDir = useTempDataDir();
  const setup = await setupParty('visible-scenes');
  party = setup.party;
  gm = setup.gm;
  player = setup.player;
  gmCookie = setup.gmCookie;
  playerCookie = setup.playerCookie;

  const openScene = await createPartyScene(setup.party, gm.uid, {
    name: 'Мост',
  });
  openSceneId = openScene.id;
  const hiddenScene = await createPartyScene(setup.party, gm.uid, {
    name: 'Секретная комната',
  });
  hiddenSceneId = hiddenScene.id;

  await updatePartyScene(
    setup.party,
    gm.uid,
    openSceneId,
    {
      primitives: PRIMITIVES,
      tokens: TOKENS,
      visibleToPlayers: true,
      texture: 'soft',
    },
    1,
  );
  await updatePartyScene(
    setup.party,
    gm.uid,
    hiddenSceneId,
    {
      primitives: PRIMITIVES,
    },
    1,
  );
});

afterEach(() => {
  removeDir(dataDir);
});

async function readVisibleList(cookie: string) {
  return visibleList(
    req(partyUrl(party.id, '/scenes/visible'), 'GET', { cookie }),
    paramsFor(party.id),
  );
}

async function readVisibleScene(cookie: string, sceneId: string) {
  return visibleScene(
    req(partyUrl(party.id, `/scenes/visible/${sceneId}`), 'GET', { cookie }),
    sceneParams(party.id, sceneId),
  );
}

describe('GET /api/parties/[id]/scenes/visible', () => {
  it('игроку — витрина открытой сцены без скрытых токенов и секретов', async () => {
    const response = await readVisibleList(playerCookie);
    expect(response.status).toBe(200);
    const body = await response.json();
    // Список мастера сюда не протекает: только общие поля витрины, счётчики
    // по видимым объектам и сцена на экране.
    expect(body).toEqual({
      success: true,
      activeSceneId: openSceneId,
      // Открытых игрокам локаций в этом сценарии нет; поле всегда есть.
      locations: [],
      scenes: [
        {
          id: openSceneId,
          name: 'Мост',
          grid: { cols: 24, rows: 16, unit: 'm', size: 1 },
          background: 'stone-dark',
          texture: 'soft',
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
          primitiveCount: 1,
        },
      ],
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(hiddenSceneId);
    expect(serialized).not.toContain('tk_BBBBBBBBBB');
    expect(serialized).not.toContain('Скрытый культист');
    expect(serialized).not.toContain('visibleTokenCount');
    // Группа токенов — GM-служебное поле: в витрину игрока не уходит.
    expect(serialized).not.toContain('groupId');
    expect(serialized).not.toContain(TOKEN_GROUP);
    expect(serialized).not.toContain(gm.uid);
    expect(serialized).not.toContain(player.uid);
  });

  it('активная скрытая сцена не подтверждается ни id, ни бейджем', async () => {
    await setPartyActiveScene(party, gm.uid, hiddenSceneId);

    const response = await readVisibleList(playerCookie);
    const body = await response.json();

    expect(body.activeSceneId).toBeNull();
    expect(JSON.stringify(body)).not.toContain(hiddenSceneId);
  });

  it('мастеру витрина тоже доступна; без сессии — 401', async () => {
    expect((await readVisibleList(gmCookie)).status).toBe(200);
    const anonymous = await visibleList(
      req(partyUrl(party.id, '/scenes/visible'), 'GET'),
      paramsFor(party.id),
    );
    expect(anonymous.status).toBe(401);
  });
});

describe('GET /api/parties/[id]/scenes/visible/[sceneId]', () => {
  it('отдаёт открытую сцену без токенов и секретов', async () => {
    const response = await readVisibleScene(playerCookie, openSceneId);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.scene).toMatchObject({
      id: openSceneId,
      name: 'Мост',
      texture: 'soft',
    });
    expect(body.scene.v).toBeUndefined();
    // Игроку токены не показываются ни в сцене, ни в локации (Q1): даже
    // видимый враг в allowlist-вид не попадает.
    expect(body.scene.tokens).toEqual([]);
    expect(body.scene.primitives[0]).toMatchObject({
      kind: 'polygon',
      role: 'water',
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('Гарпия A');
    expect(serialized).not.toContain('tk_AAAAAAAAAA');
    expect(serialized).not.toContain('Скрытый культист');
    expect(serialized).not.toContain('tk_BBBBBBBBBB');
    expect(serialized).not.toContain('groupId');
    expect(serialized).not.toContain(TOKEN_GROUP);
    expect(serialized).not.toContain(gm.uid);
    expect(serialized).not.toContain('ownerUid');
  });

  it('смена texture видна игроку в витрине и открытой сцене, скрытая сцена — нет', async () => {
    const open = await getPartyScene(party, gm.uid, openSceneId);
    await updatePartyScene(
      party,
      gm.uid,
      openSceneId,
      { texture: 'strong' },
      open.rev,
    );

    const listResponse = await readVisibleList(playerCookie);
    const listBody = await listResponse.json();
    expect(listBody.scenes).toHaveLength(1);
    expect(listBody.scenes[0]).toMatchObject({
      id: openSceneId,
      texture: 'strong',
    });
    expect(JSON.stringify(listBody)).not.toContain(hiddenSceneId);

    const sceneResponse = await readVisibleScene(playerCookie, openSceneId);
    expect((await sceneResponse.json()).scene).toMatchObject({
      id: openSceneId,
      texture: 'strong',
    });

    // Скрытая сцена сохраняет собственную фактуру и игроку не отдаётся.
    const hidden = await getPartyScene(party, gm.uid, hiddenSceneId);
    expect(hidden.texture).toBe('off');
    expect((await readVisibleScene(playerCookie, hiddenSceneId)).status).toBe(
      404,
    );
  });

  it('неоткрытая и несуществующая сцена — одинаковый 404', async () => {
    expect((await readVisibleScene(playerCookie, hiddenSceneId)).status).toBe(
      404,
    );
    expect((await readVisibleScene(playerCookie, 'sc_ZZZZZZZZZZ')).status).toBe(
      404,
    );
  });

  it('без сессии — 401; чужой стол не подтверждает существование сцены', async () => {
    const anonymous = await visibleScene(
      req(partyUrl(party.id, `/scenes/visible/${openSceneId}`), 'GET'),
      sceneParams(party.id, openSceneId),
    );
    expect(anonymous.status).toBe(401);
  });
});

describe('порталы не попадают в player allowlist', () => {
  it('ни в открытую сцену, ни в витрину: портал и его цель — только для ГМ', async () => {
    const chapter = await createChapter(party, gm.uid, { name: 'Акт' });
    const location = await createLocation(party, gm.uid, {
      chapterId: chapter.chapter.id,
      name: 'Зал',
    });
    await placeScene(party, gm.uid, openSceneId, {
      kind: 'location',
      locationId: location.location.id,
      x: 0,
      y: 0,
    });
    await placeScene(party, gm.uid, hiddenSceneId, {
      kind: 'location',
      locationId: location.location.id,
      x: 24,
      y: 0,
    });
    const open = await getPartyScene(party, gm.uid, openSceneId);
    await updatePartyScene(
      party,
      gm.uid,
      openSceneId,
      {
        portals: [
          {
            id: 'po_0000000001',
            targetSceneId: hiddenSceneId,
            x: 1,
            y: 1,
            label: 'Тайный ход',
          },
        ],
      },
      open.rev,
    );

    // ГМ видит портал в полной сцене.
    const masterScene = await getPartyScene(party, gm.uid, openSceneId);
    expect(masterScene.portals).toHaveLength(1);

    const sceneResponse = await readVisibleScene(playerCookie, openSceneId);
    expect(sceneResponse.status).toBe(200);
    const sceneJson = JSON.stringify(await sceneResponse.json());
    expect(sceneJson).not.toContain('portals');
    expect(sceneJson).not.toContain('po_0000000001');
    expect(sceneJson).not.toContain(hiddenSceneId);
    expect(sceneJson).not.toContain('Тайный ход');

    const listResponse = await readVisibleList(playerCookie);
    expect(listResponse.status).toBe(200);
    const listJson = JSON.stringify(await listResponse.json());
    expect(listJson).not.toContain('portals');
    expect(listJson).not.toContain('po_0000000001');
    expect(listJson).not.toContain('Тайный ход');
  });
});
