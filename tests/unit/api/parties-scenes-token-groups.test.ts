import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  GET as sceneGet,
  PATCH as scenePatch,
} from '@/app/api/parties/[id]/scenes/[sceneId]/route';
import { POST as scenesPost } from '@/app/api/parties/[id]/scenes/route';
import { parseSceneValue } from '@/lib/scene';

import { removeDir, useTempDataDir } from '@tests/support';
import { json, jsonRequest, req } from '@tests/support/http';
import {
  paramsFor,
  partyUrl,
  sceneParams,
  setupParty,
} from '@tests/support/party-http';

/**
 * HTTP-контракт токен-групп (v10, текущая схема v11): PATCH принимает `groupId` токенов,
 * сохраняет его и проверяет однородность на объединённой сцене (смешение с
 * примитивами — 400 `invalid_payload`, сцена не меняется); формат `grp_…` и
 * уникальность PC-листа остаются per-token. Публичный payload без `groupId`
 * — в `display-payload.test.ts`.
 */

const TOKEN_GROUP = 'grp_0000000009';
const PRIMITIVE_GROUP = 'grp_0000000001';
const RECT = {
  id: 'sp_0000000001',
  kind: 'rect' as const,
  role: 'floor' as const,
  opacity: 1,
  x: 1,
  y: 6,
  w: 3,
  h: 2,
  groupId: PRIMITIVE_GROUP,
};
const RECT_B = { ...RECT, id: 'sp_0000000002', x: 5 };
const TOKEN_A = {
  id: 'tk_0000000001',
  kind: 'npc' as const,
  label: 'А',
  x: 1,
  y: 1,
  size: 1 as const,
  visible: true,
  showHp: false,
};
const TOKEN_B = { ...TOKEN_A, id: 'tk_0000000002', x: 3, label: 'Б' };
const GROUPED_TOKENS = [
  { ...TOKEN_A, groupId: TOKEN_GROUP },
  { ...TOKEN_B, groupId: TOKEN_GROUP },
];

let dataDir: string;
let gmCookie: string;
let playerCookie: string;
let party: Awaited<ReturnType<typeof setupParty>>['party'];

beforeEach(async () => {
  dataDir = useTempDataDir();
  const setup = await setupParty('scene-token-groups');
  gmCookie = setup.gmCookie;
  playerCookie = setup.playerCookie;
  party = setup.party;
});

afterEach(() => {
  removeDir(dataDir);
});

async function createScene(): Promise<string> {
  const response = await scenesPost(
    json({ name: 'Зал' }, { cookie: gmCookie }),
    paramsFor(party.id),
  );
  expect(response.status).toBe(201);
  return (await response.json()).scene.id as string;
}

async function patchScene(
  sceneId: string,
  body: Record<string, unknown>,
  ifMatch = '"1"',
) {
  return scenePatch(
    jsonRequest(partyUrl(party.id, `/scenes/${sceneId}`), 'PATCH', body, {
      cookie: gmCookie,
      'if-match': ifMatch,
    }),
    sceneParams(party.id, sceneId),
  );
}

async function readScene(sceneId: string) {
  const response = await sceneGet(
    req(partyUrl(party.id, `/scenes/${sceneId}`), 'GET', { cookie: gmCookie }),
    sceneParams(party.id, sceneId),
  );
  expect(response.status).toBe(200);
  return (await response.json()).scene as Record<string, unknown>;
}

describe('PATCH /scenes: группы токенов v10 в схеме v11', () => {
  it('принимает и сохраняет группу токенов; сцена остаётся v11', async () => {
    const sceneId = await createScene();
    const primitives = [RECT, RECT_B];
    const response = await patchScene(sceneId, {
      primitives,
      tokens: GROUPED_TOKENS,
    });
    expect(response.status).toBe(200);
    const patched = (await response.json()).scene;
    expect(patched).toMatchObject({ v: 11, rev: 2 });
    expect(patched.tokens.map((t: { groupId?: string }) => t.groupId)).toEqual([
      TOKEN_GROUP,
      TOKEN_GROUP,
    ]);
    const stored = await readScene(sceneId);
    expect(
      (stored.tokens as Array<{ groupId?: string }>).map((t) => t.groupId),
    ).toEqual([TOKEN_GROUP, TOKEN_GROUP]);
    expect(parseSceneValue(stored, null, true).v).toBe(11);
  });

  it('смешение groupId у примитивов и токенов в одном PATCH — 400, сцена не меняется', async () => {
    const sceneId = await createScene();
    // Сначала валидная группа примитивов.
    const first = await patchScene(sceneId, {
      primitives: [RECT, RECT_B],
      tokens: [TOKEN_A],
    });
    expect(first.status).toBe(200);

    // Теперь тот же groupId у токенов: смешение ловится и в PATCH, и при
    // итоговом разборе объединённой сцены.
    const mixed = await patchScene(
      sceneId,
      {
        tokens: [
          { ...TOKEN_A, groupId: PRIMITIVE_GROUP },
          { ...TOKEN_B, groupId: PRIMITIVE_GROUP },
        ],
      },
      '"2"',
    );
    expect(mixed.status).toBe(400);
    expect(await mixed.json()).toMatchObject({ reason: 'invalid_payload' });
    const unchanged = await readScene(sceneId);
    expect(unchanged.rev).toBe(2);
    expect(
      (unchanged.tokens as Array<{ groupId?: string }>).some(
        (token) => token.groupId !== undefined,
      ),
    ).toBe(false);

    // И наоборот: примитивы с groupId, уже занятым токенами.
    const grouped = await patchScene(
      sceneId,
      { tokens: GROUPED_TOKENS },
      '"2"',
    );
    expect(grouped.status).toBe(200);
    const conflict = await patchScene(
      sceneId,
      {
        primitives: [
          { ...RECT, groupId: TOKEN_GROUP },
          { ...RECT_B, groupId: TOKEN_GROUP },
        ],
      },
      '"3"',
    );
    expect(conflict.status).toBe(400);
    expect(await conflict.json()).toMatchObject({ reason: 'invalid_payload' });
    const still = await readScene(sceneId);
    expect(
      (still.primitives as Array<{ groupId?: string }>).map(
        (primitive) => primitive.groupId,
      ),
    ).toEqual([PRIMITIVE_GROUP, PRIMITIVE_GROUP]);
    expect(still.rev).toBe(3);
  });

  it('смешение в одном теле PATCH и битый формат groupId — 400', async () => {
    const sceneId = await createScene();
    const mixedBody = await patchScene(sceneId, {
      primitives: [RECT, RECT_B],
      tokens: [
        { ...TOKEN_A, groupId: PRIMITIVE_GROUP },
        { ...TOKEN_B, groupId: PRIMITIVE_GROUP },
      ],
    });
    expect(mixedBody.status).toBe(400);
    expect(await mixedBody.json()).toMatchObject({ reason: 'invalid_payload' });

    for (const groupId of ['grp_bad', '0123456789', 42]) {
      const bad = await patchScene(sceneId, {
        tokens: [{ ...TOKEN_A, groupId }],
      });
      expect(bad.status, String(groupId)).toBe(400);
      expect(await bad.json()).toMatchObject({ reason: 'invalid_payload' });
    }
    // Сцена не изменилась ни от одного отказа.
    expect((await readScene(sceneId)).rev).toBe(1);
  });

  it('PC-уникальность остаётся per-token: группа её не обходит', async () => {
    const sceneId = await createScene();
    const pc = (id: string, characterId = 'char_1') => ({
      id,
      kind: 'pc' as const,
      characterId,
      label: 'Игрок',
      x: 1,
      y: 1,
      size: 1 as const,
      visible: true,
      showHp: true,
    });
    const duplicate = await patchScene(sceneId, {
      tokens: [
        { ...pc('tk_0000000001'), groupId: TOKEN_GROUP },
        { ...pc('tk_0000000002'), groupId: TOKEN_GROUP },
      ],
    });
    expect(duplicate.status).toBe(400);
    expect(await duplicate.json()).toMatchObject({ reason: 'invalid_payload' });
    // Та же группа у разных листов — валидно.
    const ok = await patchScene(sceneId, {
      tokens: [
        { ...pc('tk_0000000001'), groupId: TOKEN_GROUP },
        { ...pc('tk_0000000002', 'char_2'), groupId: TOKEN_GROUP },
      ],
    });
    expect(ok.status).toBe(200);
    expect(
      (await ok.json()).scene.tokens.map(
        (t: { groupId?: string }) => t.groupId,
      ),
    ).toEqual([TOKEN_GROUP, TOKEN_GROUP]);
  });

  it('токены-группы доступны только мастеру: игрок получает 403 на PATCH', async () => {
    const sceneId = await createScene();
    const response = await scenePatch(
      jsonRequest(
        partyUrl(party.id, `/scenes/${sceneId}`),
        'PATCH',
        { tokens: GROUPED_TOKENS },
        { cookie: playerCookie, 'if-match': '"1"' },
      ),
      sceneParams(party.id, sceneId),
    );
    expect(response.status).toBe(403);
    expect((await readScene(sceneId)).rev).toBe(1);
  });
});
