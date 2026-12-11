import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { PartyRecordV1 } from '@/lib/parties/record';
import { SCENE_LIMITS } from '@/lib/parties/scene-limits';
import { createPartyScene, updatePartyScene } from '@/lib/parties/scenes';

import { removeDir, useTempDataDir } from '@tests/support';
import {
  createScene,
  expectSceneError,
  makeShape,
  makeToken,
  newSceneParty,
} from '@tests/support/party-scenes';

/**
 * Модель сцены и лимиты: дефолты, хранение примитивов/токенов, отказы.
 * Жизненный цикл (rev/активная/удаление/карантин) — в
 * `parties-scenes-lifecycle.test.ts`.
 */

let dataDir: string;
let gmUid: string;
let playerUid: string;
let party: PartyRecordV1;

beforeEach(async () => {
  dataDir = useTempDataDir();
  ({ gmUid, playerUid, party } = await newSceneParty());
});

afterEach(() => {
  removeDir(dataDir);
});

describe('сцена: создание и модель', () => {
  it('пишет файл сцены и делает первую сцену активной', async () => {
    const revBefore = party.rev;
    const { scene, party: fresh } = await createScene(party, gmUid);

    expect(scene.id).toMatch(/^sc_[0-9A-HJKMNP-TV-Z]{10}$/);
    expect(scene).toMatchObject({
      v: 2,
      visibleToPlayers: false,
      name: 'Мост через каньон',
      rev: 1,
      background: 'stone-dark',
      grid: { cols: 24, rows: 16, unit: 'm', size: 1 },
      primitives: [],
      tokens: [],
    });
    expect(fresh.activeSceneId).toBe(scene.id);
    expect(fresh.scenesRev).toBe(1);
    // Правка карты не двигает версию стола: иначе чужой If-Match ломался бы.
    expect(fresh.rev).toBe(revBefore);
  });

  it('не переключает активную сцену при создании следующей', async () => {
    const first = await createScene(party, gmUid, 'Мост');
    const second = await createScene(first.party, gmUid, 'Гнездо');
    expect(second.party.activeSceneId).toBe(first.scene.id);
    expect(second.scene.id).not.toBe(first.scene.id);
  });

  it('хранит примитивы и токены, скрытые токены остаются в файле', async () => {
    const { scene, party: fresh } = await createScene(party, gmUid);
    const member = fresh.members.find((item) => item.uid === playerUid)!;
    const updated = await updatePartyScene(
      party,
      gmUid,
      scene.id,
      {
        primitives: [makeShape('sp_0123456789', 'wall')],
        tokens: [
          {
            id: 'tk_0123456789',
            kind: 'pc',
            memberId: member.id,
            label: 'Кай',
            x: 3.5,
            y: 4,
            size: 1,
            visible: false,
            showHp: true,
          },
          makeToken('tk_ABCDEFGHJK'),
        ],
      },
      1,
    );
    expect(updated.rev).toBe(2);
    expect(updated.tokens).toHaveLength(2);
    expect(updated.tokens[0].showHp).toBe(true);
    expect(updated.tokens[1]).toMatchObject({
      kind: 'enemy',
      visible: true,
      showHp: false,
    });
  });
});

describe('сцена: лимиты и проверки', () => {
  it('ограничивает название и сетку', async () => {
    expect(
      (
        await expectSceneError(
          createPartyScene(party, gmUid, { name: 'x'.repeat(81) }),
        )
      ).reason,
    ).toBe('invalid_payload');
    for (const grid of [
      { cols: 25, rows: 16, unit: 'm', size: 1 },
      { cols: 24, rows: 25, unit: 'm', size: 1 },
      { cols: 3, rows: 16, unit: 'm', size: 1 },
      { cols: 24, rows: 16, unit: 'px', size: 1 },
    ]) {
      const error = await expectSceneError(
        createPartyScene(party, gmUid, { name: 'Сцена', grid }),
      );
      expect(error.reason).toBe('invalid_payload');
    }
  });

  it('ограничивает фигуры, точки и токены', async () => {
    const { scene } = await createScene(party, gmUid);

    const tooManyShapes = Array.from({ length: 301 }, (_, index) =>
      makeShape(`sp_${String(index).padStart(10, '0')}`),
    );
    expect(
      (
        await expectSceneError(
          updatePartyScene(
            party,
            gmUid,
            scene.id,
            { primitives: tooManyShapes },
            1,
          ),
        )
      ).reason,
    ).toBe('invalid_payload');

    const onePoint = {
      ...makeShape('sp_0123456789'),
      points: [{ x: 0, y: 0 }],
    };
    expect(
      (
        await expectSceneError(
          updatePartyScene(
            party,
            gmUid,
            scene.id,
            { primitives: [onePoint] },
            1,
          ),
        )
      ).reason,
    ).toBe('invalid_payload');

    const badWidth = {
      ...makeShape('sp_0123456789'),
      kind: 'polygon' as const,
      width: 1,
    };
    expect(
      (
        await expectSceneError(
          updatePartyScene(
            party,
            gmUid,
            scene.id,
            { primitives: [badWidth] },
            1,
          ),
        )
      ).reason,
    ).toBe('invalid_payload');

    const tooManyTokens = Array.from({ length: 65 }, (_, index) =>
      makeToken(`tk_${String(index).padStart(10, '0')}`),
    );
    expect(
      (
        await expectSceneError(
          updatePartyScene(
            party,
            gmUid,
            scene.id,
            { tokens: tooManyTokens },
            1,
          ),
        )
      ).reason,
    ).toBe('invalid_payload');
  });

  it('держит не больше сцен на стол', async () => {
    let current = party;
    for (let index = 0; index < SCENE_LIMITS.scenesPerParty; index += 1) {
      current = (await createScene(current, gmUid, `Сцена ${index}`)).party;
    }
    const error = await expectSceneError(
      createPartyScene(current, gmUid, {
        name: String(SCENE_LIMITS.scenesPerParty + 1),
      }),
    );
    expect(error.status).toBe(409);
    expect(error.reason).toBe('quota_exceeded');
  });

  it('не принимает чужой memberId и нечисловые флаги токена', async () => {
    const { scene } = await createScene(party, gmUid);
    const invalidTokens = [
      makeToken('tk_0123456789', { memberId: 'm_0123456789' }),
      makeToken('tk_0123456789', { size: 4 }),
      makeToken('tk_0123456789', { kind: 'pc', showHp: 'yes' }),
      makeToken('tk_0123456789', { visible: 'no' }),
      makeToken('tk_0123456789', {
        manualVitals: { current: 5, max: 1 },
      }),
      makeToken('tk_0123456789', {
        manualVitals: { current: 1.5, max: 5 },
      }),
    ];
    for (const bad of invalidTokens) {
      const error = await expectSceneError(
        updatePartyScene(party, gmUid, scene.id, { tokens: [bad] }, 1),
      );
      expect(error.reason).toBe('invalid_payload');
    }
  });
});
