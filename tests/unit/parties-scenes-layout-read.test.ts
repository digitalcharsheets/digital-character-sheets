import fs from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getPartyScene, updatePartyScene } from '@/lib/parties';

import {
  installLayoutTest,
  LAYOUT_TEST_NOW,
} from '@tests/support/layout-service';
import { expectSceneError } from '@tests/support/party-scenes';

const layoutCalls = vi.hoisted(() => ({ count: 0 }));
const storeCalls = vi.hoisted(() => ({ updateParty: 0 }));

vi.mock('@/lib/parties/layout-service', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/parties/layout-service')>();
  return {
    ...actual,
    getPartyLayout: async (
      ...args: Parameters<typeof actual.getPartyLayout>
    ) => {
      layoutCalls.count += 1;
      return actual.getPartyLayout(...args);
    },
  };
});

vi.mock('@/lib/parties/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/parties/store')>();
  return {
    ...actual,
    updateParty: async (...args: Parameters<typeof actual.updateParty>) => {
      storeCalls.updateParty += 1;
      return actual.updateParty(...args);
    },
  };
});

/**
 * PATCH сцены в локации не должен читать раскладку ради токенов/инициативы:
 * это горячий путь ведения. Иначе он загружает все сцены стола и обходит
 * каталог, а объём работы растёт вместе с числом сцен.
 */
const t = installLayoutTest();

beforeEach(() => {
  layoutCalls.count = 0;
  storeCalls.updateParty = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('updatePartyScene: раскладка читается только для своих полей', () => {
  it('tokens/initiative/имя не вызывают getPartyLayout и не обходят каталог', async () => {
    const { scene } = await t.seedLayout();
    const initial = await getPartyScene(await t.fresh(), t.gmUid, scene.id);
    const readdir = vi.spyOn(fs, 'readdir');
    storeCalls.updateParty = 0;

    const afterTokens = await updatePartyScene(
      await t.fresh(),
      t.gmUid,
      scene.id,
      { tokens: [] },
      initial.rev,
    );
    expect(afterTokens.rev).toBe(initial.rev + 1);
    expect(layoutCalls.count).toBe(0);
    expect(storeCalls.updateParty).toBe(0);
    expect(readdir).not.toHaveBeenCalled();

    const current = await getPartyScene(await t.fresh(), t.gmUid, scene.id);
    await updatePartyScene(
      await t.fresh(),
      t.gmUid,
      scene.id,
      {
        initiative: { enabled: true, round: 1, turnTokenId: null, entries: [] },
      },
      current.rev,
    );
    expect(layoutCalls.count).toBe(0);

    const afterInitiative = await getPartyScene(
      await t.fresh(),
      t.gmUid,
      scene.id,
    );
    await updatePartyScene(
      await t.fresh(),
      t.gmUid,
      scene.id,
      { name: 'Новое имя', visibleToPlayers: true },
      afterInitiative.rev,
    );
    expect(layoutCalls.count).toBe(0);
    expect(storeCalls.updateParty).toBe(0);
    expect(readdir).not.toHaveBeenCalled();
  });

  it('grid/background/portals сохраняют проверку раскладки', async () => {
    const { scene } = await t.seedLayout();
    const current = await getPartyScene(await t.fresh(), t.gmUid, scene.id);

    await updatePartyScene(
      await t.fresh(),
      t.gmUid,
      scene.id,
      { grid: { ...current.grid } },
      current.rev,
    );
    expect(layoutCalls.count).toBeGreaterThan(0);

    layoutCalls.count = 0;
    const afterGrid = await getPartyScene(await t.fresh(), t.gmUid, scene.id);
    await updatePartyScene(
      await t.fresh(),
      t.gmUid,
      scene.id,
      { background: afterGrid.background },
      afterGrid.rev,
    );
    expect(layoutCalls.count).toBeGreaterThan(0);

    layoutCalls.count = 0;
    const afterBackground = await getPartyScene(
      await t.fresh(),
      t.gmUid,
      scene.id,
    );
    await updatePartyScene(
      await t.fresh(),
      t.gmUid,
      scene.id,
      { portals: [] },
      afterBackground.rev,
    );
    expect(layoutCalls.count).toBeGreaterThan(0);
  });

  it('неверный портал по-прежнему даёт layout_conflict', async () => {
    const { scene } = await t.seedLayout();
    const current = await getPartyScene(await t.fresh(), t.gmUid, scene.id);

    const error = await expectSceneError(
      updatePartyScene(
        await t.fresh(),
        t.gmUid,
        scene.id,
        {
          portals: [
            {
              id: 'po_0123456789',
              targetSceneId: 'sc_0123456789',
              x: 1,
              y: 1,
            },
          ],
        },
        current.rev,
        { nowMs: LAYOUT_TEST_NOW + 20_000 },
      ),
    );
    expect(error).toMatchObject({
      status: 409,
      reason: 'layout_conflict',
      extra: { code: 'portal_target_unknown' },
    });
    expect(layoutCalls.count).toBeGreaterThan(0);
  });
});
