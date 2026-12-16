import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createPartyScene,
  getPartyScene,
  listPartyScenes,
  updatePartyScene,
  type PartyRecordV1,
} from '@/lib/parties';
import { getQuarantineDir } from '@/lib/storage';

import { readJson, removeDir, useTempDataDir } from '@tests/support';
import {
  createScene,
  expectSceneError,
  newSceneParty,
  reloadParty,
  scenePath,
} from '@tests/support/party-scenes';

/**
 * Legacy-сцены: файл, записанный мягким валидатором, содержит координаты вне
 * шага 0.5. Чтение обязано оставить его доступным, tokens-only PATCH из
 * ведения и полное сохранение редактора — пройти, а новые координаты вне
 * сетки — получить 400.
 */

const LEGACY_RECT_ID = 'sp_0123456789';
const LEGACY_ELLIPSE_ID = 'sp_ABCDEFGHJK';
const LEGACY_LABEL_ID = 'sp_0000000001';
const LEGACY_TOKEN_ID = 'tk_0123456789';
const NEW_TOKEN_ID = 'tk_ABCDEFGHJK';

let dataDir: string;
let gmUid: string;
let party: PartyRecordV1;

beforeEach(async () => {
  dataDir = useTempDataDir();
  ({ gmUid, party } = await newSceneParty());
});

afterEach(() => {
  removeDir(dataDir);
});

function legacyPrimitives() {
  return [
    {
      id: LEGACY_RECT_ID,
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 1.3,
      y: 1,
      w: 2.5,
      h: 2,
    },
    {
      id: LEGACY_ELLIPSE_ID,
      kind: 'ellipse',
      role: 'water',
      opacity: 1,
      cx: 8,
      cy: 6,
      rx: 2.5,
      ry: 1.8,
    },
    {
      id: LEGACY_LABEL_ID,
      kind: 'label',
      x: 0.75,
      y: 2,
      text: 'Старая метка',
      opacity: 1,
    },
  ];
}

function legacyTokens() {
  return [
    {
      id: LEGACY_TOKEN_ID,
      kind: 'enemy',
      label: 'Страж',
      x: 1.3,
      y: 2.5,
      size: 1,
      visible: true,
      showHp: false,
    },
  ];
}

/** Создать сцену через сервис и переписать файл legacy-геометрией. */
async function seedLegacyScene(): Promise<{
  sceneId: string;
  raw: Record<string, unknown>;
}> {
  const { scene } = await createScene(party, gmUid, 'Старая карта');
  const file = scenePath(party.id, scene.id);
  const raw = readJson<Record<string, unknown>>(file);
  raw.primitives = legacyPrimitives();
  raw.tokens = legacyTokens();
  fs.writeFileSync(file, JSON.stringify(raw));
  return { sceneId: scene.id, raw };
}

function quarantinedFor(sceneId: string): boolean {
  const dir = getQuarantineDir('parties');
  if (!fs.existsSync(dir)) return false;
  return fs
    .readdirSync(dir)
    .some((name) => name.startsWith(`${party.id}-${sceneId}`));
}

describe('legacy-сцена в сервисе', () => {
  it('читается мастером и не отправляется в карантин', async () => {
    const { sceneId } = await seedLegacyScene();
    const read = await getPartyScene(party, gmUid, sceneId);
    expect(read.primitives).toHaveLength(3);
    expect(read.primitives[0]).toMatchObject({ x: 1.3, w: 2.5 });
    expect(read.primitives[1]).toMatchObject({ ry: 1.8 });
    expect(read.primitives[2]).toMatchObject({ x: 0.75 });
    expect(read.tokens[0]).toMatchObject({ x: 1.3, y: 2.5 });

    const list = await listPartyScenes(party, gmUid);
    expect(list.scenes.map((item) => item.id)).toEqual([sceneId]);
    expect(quarantinedFor(sceneId)).toBe(false);
  });

  it('tokens-only PATCH из ведения проходит и сохраняет legacy-геометрию', async () => {
    const { sceneId } = await seedLegacyScene();
    const current = await getPartyScene(party, gmUid, sceneId);
    const fresh = await reloadParty(party.id);
    const added = {
      id: NEW_TOKEN_ID,
      kind: 'enemy' as const,
      label: 'Новый враг',
      x: 3,
      y: 3,
      size: 1 as const,
      visible: true,
      showHp: false,
    };
    const updated = await updatePartyScene(
      fresh,
      gmUid,
      sceneId,
      { tokens: [...current.tokens, added] },
      current.rev,
    );
    expect(updated.rev).toBe(current.rev + 1);
    expect(updated.tokens).toHaveLength(2);
    expect(updated.primitives[1]).toMatchObject({ ry: 1.8 });
    expect(updated.primitives[0]).toMatchObject({ x: 1.3 });

    const reread = await getPartyScene(fresh, gmUid, sceneId);
    expect(reread.tokens).toHaveLength(2);
    expect(reread.primitives[2]).toMatchObject({ x: 0.75 });
  });

  it('полное сохранение редактора с той же legacy-геометрией проходит', async () => {
    const { sceneId } = await seedLegacyScene();
    const current = await getPartyScene(party, gmUid, sceneId);
    const fresh = await reloadParty(party.id);
    const updated = await updatePartyScene(
      fresh,
      gmUid,
      sceneId,
      {
        name: 'Переименована',
        primitives: current.primitives,
        tokens: current.tokens,
      },
      current.rev,
    );
    expect(updated.name).toBe('Переименована');
    expect(updated.primitives[1]).toMatchObject({ ry: 1.8 });
    expect(updated.tokens[0]).toMatchObject({ x: 1.3 });
  });

  it('новый примитив или изменение legacy-поля вне сетки — 400', async () => {
    const { sceneId } = await seedLegacyScene();
    const current = await getPartyScene(party, gmUid, sceneId);

    const fresh = await reloadParty(party.id);
    const newBad = {
      id: 'sp_0000000002',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 1.7,
      y: 1,
      w: 1,
      h: 1,
    };
    const addedBad = await expectSceneError(
      updatePartyScene(
        fresh,
        gmUid,
        sceneId,
        { primitives: [...current.primitives, newBad] },
        current.rev,
      ),
    );
    expect(addedBad).toMatchObject({
      status: 400,
      reason: 'invalid_payload',
    });

    const movedBad = await expectSceneError(
      updatePartyScene(
        fresh,
        gmUid,
        sceneId,
        {
          primitives: current.primitives.map((primitive) =>
            primitive.kind === 'ellipse'
              ? { ...primitive, ry: 1.9 }
              : primitive,
          ),
        },
        current.rev,
      ),
    );
    expect(movedBad).toMatchObject({ status: 400, reason: 'invalid_payload' });

    const tokenBad = await expectSceneError(
      updatePartyScene(
        fresh,
        gmUid,
        sceneId,
        {
          tokens: current.tokens.map((token) => ({ ...token, x: 2.3 })),
        },
        current.rev,
      ),
    );
    expect(tokenBad).toMatchObject({ status: 400, reason: 'invalid_payload' });

    // Ни один отклонённый PATCH не записал файл.
    const after = await getPartyScene(fresh, gmUid, sceneId);
    expect(after.rev).toBe(current.rev);
    expect(after.primitives).toHaveLength(3);
    expect(after.primitives[1]).toMatchObject({ ry: 1.8 });
  });

  it('у чистой сцены допуска legacy нет: координаты вне шага отклоняются', async () => {
    const created = await createPartyScene(party, gmUid, {
      name: 'Чистая сцена',
    });
    const fresh = await reloadParty(party.id);
    const error = await expectSceneError(
      updatePartyScene(
        fresh,
        gmUid,
        created.id,
        {
          primitives: [
            {
              id: 'sp_0000000002',
              kind: 'rect',
              role: 'floor',
              opacity: 1,
              x: 1.3,
              y: 1,
              w: 1,
              h: 1,
            },
          ],
        },
        1,
      ),
    );
    expect(error).toMatchObject({ status: 400, reason: 'invalid_payload' });
    await expect(
      getPartyScene(fresh, gmUid, created.id),
    ).resolves.toMatchObject({ primitives: [] });
  });
});
