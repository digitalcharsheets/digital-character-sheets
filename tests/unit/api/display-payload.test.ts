import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { saveCharacterToServer } from '@/lib/characters';
import {
  createPartyScene,
  getPartyScene,
  readPartyRecord,
  updateParty,
  updatePartyScene,
} from '@/lib/parties';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';
import { getPartyFile } from '@/lib/storage';
import { newGrantId } from '@/lib/storage/shared';

import { makeCharacter, removeDir, useTempDataDir } from '@tests/support';
import { cookieFor } from '@tests/support/character-flows';
import {
  createDisplayScene,
  createPartyWithDisplayGrants,
  issueDisplayToken,
  requestDisplay,
} from '@tests/support/party-display-grants';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';

/**
 * Публичный payload экрана: allowlist без uid/заметок/полных листов,
 * серверная фильтрация скрытых токенов и `showHp`, виталии из
 * `partySummary`, инициатива по видимым токенам.
 */

let dataDir: string;
let setup: Awaited<ReturnType<typeof createPartyWithDisplayGrants>> | undefined;
let gmCookie: string;

interface DisplayBody {
  success: boolean;
  display: {
    party: { name: string; systemId: string; lastSessionAt: string | null };
    partyCards: Array<{
      memberId: string;
      characterId: string;
      memberName: string;
      characterName: string;
      vitals: Array<{ id: string; value: string; isHealth?: boolean }>;
      conditions?: unknown[];
    }>;
    scene: {
      id: string;
      name: string;
      grid: { cols: number; rows: number; unit: string; size: number };
      texture: string;
      tokens: Array<{
        id: string;
        kind: string;
        label: string;
        showHp: boolean;
        vitals?: Array<{ id: string; value: string; isHealth?: boolean }>;
        characterName?: string;
      }>;
      primitives: unknown[];
      rev: number;
    } | null;
    initiative: {
      round: number;
      turnTokenId: string | null;
      entries: Array<{ tokenId: string; value: number }>;
    } | null;
  };
}

beforeEach(async () => {
  dataDir = useTempDataDir();
  setup = await createPartyWithDisplayGrants('display-payload');
  gmCookie = cookieFor(setup.gm.uid).cookie;
});

afterEach(() => {
  removeDir(dataDir);
  setup = undefined;
});

async function readDisplay(token: string): Promise<Response> {
  return requestDisplay(token);
}

describe('GET /api/display/<token>: allowlist', () => {
  it('отдаёт сцену без скрытых токенов и без uid/заметок/полных листов', async () => {
    const current = setup!;
    const scene = await createDisplayScene(current.party, current.gm.uid);
    expect(scene.tokens).toHaveLength(4);
    const token = await issueDisplayToken(current.party.id, gmCookie);

    const response = await readDisplay(token);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');

    const body = (await response.json()) as DisplayBody;
    expect(body.success).toBe(true);
    expect(body.display.party).toMatchObject({
      name: current.party.name,
      systemId: PARTY_TEST_SYSTEM,
      lastSessionAt: null,
    });

    // Партия: две карточки, виталии из partySummary, без полного листа.
    expect(
      body.display.partyCards.map((card) => card.characterName).sort(),
    ).toEqual(['Кай Морн', 'Серафина']);
    const card = body.display.partyCards.find(
      (item) => item.characterName === 'Кай Морн',
    )!;
    expect(card.vitals.map((vital) => vital.id)).toContain('hp');
    // Здоровье помечает плагин (`partySummary.healthVitalId`), из флага
    // клиент рисует полосу и кольцо, а не угадывает по id.
    expect(card.vitals.find((vital) => vital.id === 'hp')?.isHealth).toBe(true);
    expect(card).not.toHaveProperty('sheet');

    // Сцена: скрытый токен отсутствует, данные сетки и примитивов на месте.
    const sceneBody = body.display.scene!;
    expect(sceneBody).toMatchObject({
      id: scene.id,
      name: 'Мост через каньон',
      texture: 'off',
      rev: 2,
    });
    expect(sceneBody.grid).toMatchObject({
      cols: 24,
      rows: 16,
      unit: 'm',
      size: 1,
    });
    expect(sceneBody.primitives).toHaveLength(1);
    expect(sceneBody.tokens.map((item) => item.id).sort()).toEqual([
      'tk_AAAAAAAAAA',
      'tk_BBBBBBBBBB',
      'tk_DDDDDDDDDD',
    ]);

    // Видимый враг с showHp: имя листа и HP.
    const harpy = sceneBody.tokens.find((item) => item.id === 'tk_AAAAAAAAAA')!;
    expect(harpy).toMatchObject({ kind: 'enemy', showHp: true });
    expect(harpy.characterName).toBe('Гарпия A');
    expect(harpy.vitals?.map((vital) => vital.id)).toContain('hp');
    expect(harpy.vitals?.find((vital) => vital.id === 'hp')?.isHealth).toBe(
      true,
    );

    // Скрытый от игроков NPC-грант не даёт виталий даже видимому токену.
    const shaman = sceneBody.tokens.find(
      (item) => item.id === 'tk_BBBBBBBBBB',
    )!;
    expect(shaman.vitals).toBeUndefined();
    // PC-токен не дублирует HP: они в карточке партии.
    const pcToken = sceneBody.tokens.find(
      (item) => item.id === 'tk_DDDDDDDDDD',
    )!;
    expect(pcToken.vitals).toBeUndefined();

    const serialized = JSON.stringify(body);
    for (const uid of [
      current.gm.uid,
      current.playerA.uid,
      current.playerB.uid,
    ]) {
      expect(serialized).not.toContain(uid);
    }
    const stored = JSON.parse(
      fs.readFileSync(getPartyFile(current.party.id)!, 'utf8'),
    ) as { display?: { hash: string } };
    expect(serialized).not.toContain(stored.display!.hash);
    expect(serialized).not.toContain('gmNotes');
    expect(serialized).not.toContain('sheet');
  });

  it('отдаёт texture сцены и не расширяет allowlist скрытыми токенами', async () => {
    const current = setup!;
    const scene = await createDisplayScene(current.party, current.gm.uid);
    await updatePartyScene(
      current.party,
      current.gm.uid,
      scene.id,
      { texture: 'strong' },
      scene.rev,
    );
    const token = await issueDisplayToken(current.party.id, gmCookie);

    const response = await readDisplay(token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as DisplayBody;
    expect(body.display.scene).toMatchObject({
      id: scene.id,
      texture: 'strong',
      rev: scene.rev + 1,
    });
    // Новая фактура не расширяет allowlist: скрытый токен по-прежнему вырезан
    // сервером, а служебных полей записи в payload нет.
    expect(body.display.scene!.tokens.map((item) => item.id)).not.toContain(
      'tk_CCCCCCCCCC',
    );
    expect(body.display.scene).not.toHaveProperty('v');
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('tk_CCCCCCCCCC');
    expect(serialized).not.toContain('Скрытая тварь');
    expect(serialized).not.toContain('gmNotes');
    expect(serialized).not.toContain('ownerUid');
  });

  it('groupId токенов не уходит в публичный payload (v10)', async () => {
    const current = setup!;
    const scene = await createDisplayScene(current.party, current.gm.uid);
    const full = await getPartyScene(current.party, current.gm.uid, scene.id);
    const groupId = 'grp_0000000009';
    const tokens = full.tokens.map((token, index) =>
      index < 2 ? { ...token, groupId } : token,
    );
    await updatePartyScene(
      current.party,
      current.gm.uid,
      scene.id,
      { tokens },
      full.rev,
    );
    const token = await issueDisplayToken(current.party.id, gmCookie);
    const body = (await (await readDisplay(token)).json()) as DisplayBody;
    const sceneBody = body.display.scene!;
    for (const item of sceneBody.tokens) {
      expect(item).not.toHaveProperty('groupId');
    }
    expect(JSON.stringify(body)).not.toContain('groupId');
    expect(JSON.stringify(body)).not.toContain(groupId);
    expect(sceneBody.tokens).toHaveLength(3);
    expect(sceneBody.tokens.map((item) => item.id)).not.toContain(
      'tk_CCCCCCCCCC',
    );
  });

  it('показывает пустой экран, если активная сцена не выбрана', async () => {
    const current = setup!;
    const token = await issueDisplayToken(current.party.id, gmCookie);
    const body = (await (await readDisplay(token)).json()) as DisplayBody;
    expect(body.display.scene).toBeNull();
    expect(body.display.initiative).toBeNull();
  });
});

describe('GET /api/display/<token>: партия и PC-токен', () => {
  it('показывает все листы игрока и HP на PC-токене', async () => {
    const current = setup!;
    const fresh = (await readPartyRecord(current.party.id))!;
    const memberA = fresh.members.find(
      (member) => member.uid === current.playerA.uid,
    )!;

    // Второй лист того же игрока: на ТВ должен быть весь его состав, а не
    // только «активный» персонаж.
    await saveCharacterToServer(
      current.playerA.uid,
      makeCharacter(PARTY_TEST_SYSTEM, { id: 'char-a2', name: 'Второй лист' }),
    );
    await updateParty(current.party.id, (record) => ({
      ...record,
      grants: [
        ...record.grants,
        {
          id: newGrantId(),
          memberId: memberA.id,
          characterId: 'char-a2',
          mode: 'sheet' as const,
          permissions: { ...DEFAULT_SHARE_PERMISSIONS },
          kind: 'pc' as const,
          active: false,
          visibleToPlayers: false,
          updatedAt: new Date().toISOString(),
        },
      ],
      grantsRev: record.grantsRev + 1,
    }));

    const withGrants = (await readPartyRecord(current.party.id))!;
    const scene = await createPartyScene(withGrants, current.gm.uid, {
      name: 'Мост',
    });
    const afterScene = (await readPartyRecord(current.party.id))!;
    // PC-токен с `showHp`: кольцо HP рисуется по виталию гранта, как и полоса
    // в карточке партии.
    await updatePartyScene(
      afterScene,
      current.gm.uid,
      scene.id,
      {
        primitives: [],
        tokens: [
          {
            id: 'tk_EEEEEEEEEE',
            kind: 'pc',
            label: 'Кай',
            memberId: memberA.id,
            characterId: 'char-a',
            x: 2,
            y: 2,
            size: 1,
            visible: true,
            showHp: true,
          },
        ],
      },
      scene.rev,
    );

    const token = await issueDisplayToken(
      current.party.id,
      cookieFor(current.gm.uid).cookie,
    );
    const response = await readDisplay(token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as DisplayBody;

    expect(body.display.partyCards.map((card) => card.characterName)).toContain(
      'Второй лист',
    );
    const pcToken = body.display.scene!.tokens.find(
      (item) => item.id === 'tk_EEEEEEEEEE',
    )!;
    expect(pcToken.vitals).toBeDefined();
    expect(pcToken.vitals?.find((vital) => vital.id === 'hp')?.isHealth).toBe(
      true,
    );
  });
});

describe('GET /api/display/<token>: инициатива', () => {
  it('скрывает инициативу, если трекер сцены выключен', async () => {
    const current = setup!;
    const scene = await createDisplayScene(current.party, current.gm.uid);
    await updatePartyScene(
      current.party,
      current.gm.uid,
      scene.id,
      {
        initiative: {
          enabled: false,
          round: 3,
          turnTokenId: 'tk_AAAAAAAAAA',
          entries: [{ tokenId: 'tk_AAAAAAAAAA', value: 19 }],
        },
      },
      scene.rev,
    );
    const token = await issueDisplayToken(current.party.id, gmCookie);
    const body = (await (await readDisplay(token)).json()) as DisplayBody;
    expect(body.display.initiative).toBeNull();
  });

  it('фильтрует порядок ходов по видимым токенам', async () => {
    const current = setup!;
    const scene = await createDisplayScene(current.party, current.gm.uid);
    await updatePartyScene(
      current.party,
      current.gm.uid,
      scene.id,
      {
        initiative: {
          enabled: true,
          round: 3,
          turnTokenId: 'tk_AAAAAAAAAA',
          entries: [
            { tokenId: 'tk_AAAAAAAAAA', value: 19 },
            { tokenId: 'tk_BBBBBBBBBB', value: 18 },
            { tokenId: 'tk_CCCCCCCCCC', value: 21 },
          ],
        },
      },
      scene.rev,
    );

    const token = await issueDisplayToken(current.party.id, gmCookie);
    const body = (await (await readDisplay(token)).json()) as DisplayBody;

    expect(body.display.initiative).toEqual({
      round: 3,
      turnTokenId: 'tk_AAAAAAAAAA',
      entries: [
        { tokenId: 'tk_AAAAAAAAAA', value: 19 },
        { tokenId: 'tk_BBBBBBBBBB', value: 18 },
      ],
    });
    // В сцене скрытый токен остаётся: фильтр — задача payload.
    const storedParty = (await readPartyRecord(current.party.id))!;
    const storedScene = (await getPartyScene(
      storedParty,
      current.gm.uid,
      scene.id,
    ))!;
    expect(storedScene.initiative?.entries).toHaveLength(3);
  });
});
