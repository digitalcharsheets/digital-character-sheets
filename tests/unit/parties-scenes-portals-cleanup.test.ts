import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  deletePartyScene,
  getPartyLayout,
  getPartyScene,
  listPartyScenes,
  updatePartyScene,
  type PartyRecordV1,
} from '@/lib/parties';
import type { ScenePortal } from '@/lib/scene';

import { installLayoutTest, LAYOUT_GRID4 } from '@tests/support/layout-service';
import { scenePath } from '@tests/support/party-scenes';

/**
 * Очистка порталов при операциях раскладки: уход сцены из локации снимает её
 * порталы и входящие на неё, удаление сцены/локации снимает входящие/все
 * порталы, `applyToScenes` их сохраняет. Компенсация сбоев — отдельно, в
 * `tests/unit/parties/layout-service-compensation.test.ts`.
 */

const t = installLayoutTest();

function portal(
  targetSceneId: string,
  overrides: Partial<ScenePortal> = {},
): ScenePortal {
  return {
    id: 'po_0000000001',
    targetSceneId,
    x: 2,
    y: 2,
    label: 'Выход',
    ...overrides,
  };
}

async function setPortals(
  sceneId: string,
  portals: ScenePortal[],
  party: PartyRecordV1 = t.party,
) {
  const current = await getPartyScene(party, t.gmUid, sceneId);
  return updatePartyScene(party, t.gmUid, sceneId, { portals }, current.rev);
}

/** Три сцены 4×4 в одной локации: a (0,0), b (4,0), c (8,0). */
async function threeLocatedScenes() {
  const { chapter, location, a, b } = await t.locatedScenes();
  const c = await t.addScene('C', { grid: LAYOUT_GRID4 });
  await t.placeScene(c.id, {
    kind: 'location',
    locationId: location.id,
    x: 8,
    y: 0,
  });
  return { chapter, location, a, b, c };
}

describe('очистка порталов при операциях', () => {
  it('placeScene в главу снимает порталы сцены и входящие на неё, сохраняя чужие', async () => {
    const { chapter, a, b, c } = await threeLocatedScenes();
    await setPortals(a.id, [portal(b.id)]);
    await setPortals(b.id, [
      portal(c.id),
      portal(a.id, { id: 'po_0000000002' }),
    ]);
    await setPortals(c.id, [portal(a.id, { id: 'po_0000000003' })]);

    const beforeA = await getPartyScene(t.party, t.gmUid, a.id);
    const beforeB = await getPartyScene(t.party, t.gmUid, b.id);
    const beforeC = await getPartyScene(t.party, t.gmUid, c.id);

    const placed = await t.placeScene(a.id, {
      kind: 'chapter',
      chapterId: chapter.id,
    });
    expect(placed.scene.chapterId).toBe(chapter.id);
    expect(placed.scene.portals).toBeUndefined();
    expect(placed.scene.rev).toBe(beforeA.rev + 1);

    const afterB = await getPartyScene(t.party, t.gmUid, b.id);
    expect(afterB.portals).toEqual([portal(c.id)]);
    expect(afterB.rev).toBe(beforeB.rev + 1);
    expect(afterB.updatedAt).not.toBe(beforeB.updatedAt);

    const afterC = await getPartyScene(t.party, t.gmUid, c.id);
    expect(afterC.portals).toBeUndefined();
    expect(afterC.rev).toBe(beforeC.rev + 1);

    // Раскладка остаётся согласованной: висячих порталов нет.
    const layout = await getPartyLayout(t.party, t.gmUid);
    expect(layout.scenes.find((scene) => scene.id === a.id)?.chapterId).toBe(
      chapter.id,
    );
  });

  it('placeScene в другую локацию снимает порталы и не оставляет входящих', async () => {
    const { chapter, location, a, b } = await threeLocatedScenes();
    await setPortals(a.id, [portal(b.id)]);
    await setPortals(b.id, [portal(a.id, { id: 'po_0000000002' })]);

    const secondLocation = await t.addLocation(chapter.id, 'Второй зал');
    const moved = await t.placeScene(a.id, {
      kind: 'location',
      locationId: secondLocation.id,
      x: 0,
      y: 0,
    });
    expect(moved.scene.locationId).toBe(secondLocation.id);
    expect(moved.scene.portals).toBeUndefined();

    const afterB = await getPartyScene(t.party, t.gmUid, b.id);
    expect(afterB.portals).toBeUndefined();
    expect(afterB.locationId).toBe(location.id);

    const layout = await getPartyLayout(t.party, t.gmUid);
    expect(layout.scenes.every((scene) => scene.portals === undefined)).toBe(
      true,
    );
  });

  it('placeScene внутри той же локации порталы сохраняет и rev сцены не двигает', async () => {
    const { location, a, b } = await t.locatedScenes();
    await setPortals(a.id, [portal(b.id)]);
    const beforeA = await getPartyScene(t.party, t.gmUid, a.id);

    await t.placeScene(a.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 4,
    });
    const afterA = await getPartyScene(t.party, t.gmUid, a.id);
    expect(afterA.portals).toEqual([portal(b.id)]);
    expect(afterA.rev).toBe(beforeA.rev);
    expect(afterA.updatedAt).toBe(beforeA.updatedAt);
    const layout = await getPartyLayout(t.party, t.gmUid);
    expect(
      layout.locations
        .find((item) => item.id === location.id)
        ?.scenes.find((placement) => placement.sceneId === a.id),
    ).toMatchObject({ x: 0, y: 4 });
  });

  it('deletePartyScene снимает входящие порталы, сохраняя остальные переходы', async () => {
    const { chapter, location, a, b, c } = await threeLocatedScenes();
    // Активная сцена — первая созданная (a); удалим её.
    await setPortals(a.id, [portal(b.id)]);
    await setPortals(b.id, [portal(a.id, { id: 'po_0000000002' })]);
    await setPortals(c.id, [
      portal(a.id, { id: 'po_0000000003' }),
      portal(b.id, { id: 'po_0000000004' }),
    ]);
    const beforeB = await getPartyScene(t.party, t.gmUid, b.id);
    const beforeC = await getPartyScene(t.party, t.gmUid, c.id);

    const state = await deletePartyScene(t.party, t.gmUid, a.id);
    expect(state.activeSceneId).not.toBe(a.id);
    expect(fs.existsSync(scenePath(t.party.id, a.id))).toBe(false);

    const afterB = await getPartyScene(t.party, t.gmUid, b.id);
    expect(afterB.portals).toBeUndefined();
    expect(afterB.rev).toBe(beforeB.rev + 1);
    expect(afterB.locationId).toBe(location.id);

    const afterC = await getPartyScene(t.party, t.gmUid, c.id);
    expect(afterC.portals).toEqual([portal(b.id, { id: 'po_0000000004' })]);
    expect(afterC.rev).toBe(beforeC.rev + 1);

    const layout = await getPartyLayout(t.party, t.gmUid);
    expect(layout.scenes.some((scene) => scene.id === a.id)).toBe(false);
    expect(layout.chapters.some((item) => item.id === chapter.id)).toBe(true);
    expect(
      layout.locations.find((item) => item.id === location.id)?.scenes,
    ).toHaveLength(2);
  });

  it('deleteLocation снимает порталы у всех сцен локации, сохраняя сцены в главе', async () => {
    const { chapter, location, a, b } = await t.locatedScenes();
    await setPortals(a.id, [portal(b.id)]);
    await setPortals(b.id, [portal(a.id, { id: 'po_0000000002' })]);
    const beforeA = await getPartyScene(t.party, t.gmUid, a.id);
    const beforeB = await getPartyScene(t.party, t.gmUid, b.id);

    const result = await t.deleteLocation(location.id);
    expect(result.detachedSceneIds.sort()).toEqual([a.id, b.id].sort());

    for (const [id, before] of [
      [a.id, beforeA],
      [b.id, beforeB],
    ] as const) {
      const after = await getPartyScene(t.party, t.gmUid, id);
      expect(after.locationId).toBeUndefined();
      expect(after.chapterId).toBe(chapter.id);
      expect(after.portals).toBeUndefined();
      expect(after.rev).toBe(before.rev + 1);
    }
    await expect(getPartyLayout(t.party, t.gmUid)).resolves.toBeDefined();
  });

  it('updateLocation applyToScenes сохраняет порталы', async () => {
    const { location, a, b } = await t.locatedScenes();
    await setPortals(a.id, [portal(b.id)]);

    const result = await t.updateLocation(location.id, {
      grid: { unit: 'ft', size: 5 },
      background: 'paper',
      applyToScenes: true,
    });
    expect(result.scenes).toHaveLength(2);
    const updatedA = result.scenes!.find((scene) => scene.id === a.id)!;
    expect(updatedA.portals).toEqual([portal(b.id)]);
    expect(updatedA.grid).toMatchObject({ unit: 'ft', size: 5 });
    expect(updatedA.background).toBe('paper');

    const read = await getPartyScene(t.party, t.gmUid, a.id);
    expect(read.portals).toEqual([portal(b.id)]);
    await expect(getPartyLayout(t.party, t.gmUid)).resolves.toBeDefined();
  });

  it('удаление сцены не ломает раскладку: повторное чтение и список зелёные', async () => {
    const { a, b } = await t.locatedScenes();
    await setPortals(a.id, [portal(b.id)]);
    await deletePartyScene(t.party, t.gmUid, b.id);
    const list = await listPartyScenes(t.party, t.gmUid);
    expect(list.scenes.map((scene) => scene.id)).toEqual([a.id]);
    const layout = await getPartyLayout(t.party, t.gmUid);
    expect(layout.scenes[0].portals).toBeUndefined();
  });
});
