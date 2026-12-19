import { describe, expect, it } from 'vitest';

import {
  applySavedSceneToList,
  sceneSummaryFromRecord,
} from '@/components/scene/scene-list-update';
import {
  getPartyScene,
  listPartyScenes,
  listPlayerVisibleScenes,
  toDisplaySceneView,
  toPlayerSceneRecord,
  updatePartyScene,
} from '@/lib/parties';

import { installLayoutTest } from '@tests/support/layout-service';
import { expectSceneError } from '@tests/support/party-scenes';

/**
 * Фактура сцены (`texture`) в сервисе: create/PATCH, сводки мастера и
 * игрока, вид для превью/игрока. Ленивое чтение v8–v10 и no-op v11 на диске —
 * в `parties-scenes-versions.test.ts`, строгий разбор и цепочки апгрейда —
 * в `tests/unit/scene/scene-v11-*`.
 */

const t = installLayoutTest();

describe('сцена: texture при создании и PATCH', () => {
  it('новая сцена без texture получает off, явные off/soft/strong сохраняются', async () => {
    const byDefault = await t.addScene('Мост');
    expect(byDefault).toMatchObject({ v: 11, texture: 'off' });
    expect((await getPartyScene(t.party, t.gmUid, byDefault.id)).texture).toBe(
      'off',
    );

    for (const texture of ['off', 'soft', 'strong'] as const) {
      const scene = await t.addScene(`Сцена ${texture}`, { texture });
      expect(scene).toMatchObject({ v: 11, texture });
      expect((await getPartyScene(t.party, t.gmUid, scene.id)).texture).toBe(
        texture,
      );
    }
  });

  it('create с чужим texture — 400 invalid_payload', async () => {
    for (const texture of ['neon', 'OFF', '', null, 3, true]) {
      const error = await expectSceneError(
        t.addScene('Плохая фактура', { texture }),
      );
      expect(error.status).toBe(400);
      expect(error.reason).toBe('invalid_payload');
    }
  });

  it('PATCH проходит off → soft → strong → off по rev и не затирает другие поля', async () => {
    const scene = await t.addScene('Мост');
    const soft = await updatePartyScene(
      t.party,
      t.gmUid,
      scene.id,
      { texture: 'soft' },
      1,
    );
    expect(soft).toMatchObject({
      v: 11,
      rev: 2,
      name: 'Мост',
      background: 'stone-dark',
      texture: 'soft',
    });
    const strong = await updatePartyScene(
      t.party,
      t.gmUid,
      scene.id,
      { texture: 'strong' },
      2,
    );
    expect(strong).toMatchObject({ rev: 3, texture: 'strong' });
    const off = await updatePartyScene(
      t.party,
      t.gmUid,
      scene.id,
      { texture: 'off' },
      3,
    );
    expect(off).toMatchObject({ rev: 4, texture: 'off' });

    // Правка другого поля сохраняет выбранную фактуру, а устаревший If-Match
    // не откатывает её.
    await updatePartyScene(t.party, t.gmUid, scene.id, { texture: 'soft' }, 4);
    const renamed = await updatePartyScene(
      t.party,
      t.gmUid,
      scene.id,
      { name: 'Мост (ночь)' },
      5,
    );
    expect(renamed).toMatchObject({
      rev: 6,
      name: 'Мост (ночь)',
      texture: 'soft',
    });
    const stale = await expectSceneError(
      updatePartyScene(t.party, t.gmUid, scene.id, { texture: 'strong' }, 5),
    );
    expect(stale.status).toBe(409);
    expect(stale.reason).toBe('rev_mismatch');
    expect((await getPartyScene(t.party, t.gmUid, scene.id)).texture).toBe(
      'soft',
    );
  });

  it('PATCH с чужим texture или v: 7/v: 8/v: 9/v: 10 — 400, сцена не меняется; v: 11 принимается', async () => {
    const scene = await t.addScene('Мост');
    for (const payload of [
      { texture: 'neon' },
      { texture: 'OFF' },
      { texture: 1 },
      { v: 8, texture: 'soft' },
      { v: 8, name: 'Из v8' },
      { v: 9, name: 'Из v9' },
      { v: 9, texture: 'soft' },
      { v: 7, name: 'Из v7' },
      { v: 10, name: 'Из v10' },
      { v: 10, texture: 'soft' },
    ]) {
      const error = await expectSceneError(
        updatePartyScene(t.party, t.gmUid, scene.id, payload, 1),
      );
      expect(error.status).toBe(400);
      expect(error.reason).toBe('invalid_payload');
    }
    expect(await getPartyScene(t.party, t.gmUid, scene.id)).toMatchObject({
      v: 11,
      rev: 1,
      name: 'Мост',
      texture: 'off',
    });

    const accepted = await updatePartyScene(
      t.party,
      t.gmUid,
      scene.id,
      { v: 11, texture: 'strong' },
      1,
    );
    expect(accepted).toMatchObject({ v: 11, rev: 2, texture: 'strong' });
  });

  it('сцена в локации принимает texture: раскладка, список мастера и игрок согласны', async () => {
    const { a } = await t.locatedScenes();
    const current = await getPartyScene(t.party, t.gmUid, a.id);
    const soft = await updatePartyScene(
      t.party,
      t.gmUid,
      a.id,
      { texture: 'soft' },
      current.rev,
    );
    expect(soft).toMatchObject({
      rev: current.rev + 1,
      texture: 'soft',
      locationId: current.locationId,
    });
    expect((await getPartyScene(t.party, t.gmUid, a.id)).texture).toBe('soft');

    const masterList = await listPartyScenes(t.party, t.gmUid);
    expect(masterList.scenes.find((item) => item.id === a.id)).toMatchObject({
      texture: 'soft',
      locationId: current.locationId,
    });

    const latest = await getPartyScene(t.party, t.gmUid, a.id);
    await updatePartyScene(
      t.party,
      t.gmUid,
      a.id,
      { visibleToPlayers: true, texture: 'strong' },
      latest.rev,
    );
    const playerList = await listPlayerVisibleScenes(t.party);
    expect(playerList.scenes).toHaveLength(1);
    expect(playerList.scenes[0]).toMatchObject({
      id: a.id,
      name: 'A',
      texture: 'strong',
    });
  });

  it('applySavedSceneToList переносит texture в сводку после PATCH', async () => {
    const scene = await t.addScene('Мост');
    const saved = await updatePartyScene(
      t.party,
      t.gmUid,
      scene.id,
      { texture: 'strong' },
      1,
    );
    const before = { ...(await listPartyScenes(t.party, t.gmUid)).scenes[0] };
    // Сводка до PATCH хранила прежнюю фактуру: сохранённая сцена её заменяет.
    const stale = { ...before, texture: 'off' as const };
    const next = applySavedSceneToList(
      {
        scenes: [stale],
        chapters: [],
        locations: [],
        activeSceneId: scene.id,
        scenesRev: 1,
      },
      saved,
    );
    expect(next.scenes[0]).toMatchObject({
      id: scene.id,
      texture: 'strong',
      rev: 2,
    });
    expect(sceneSummaryFromRecord(stale, saved).texture).toBe('strong');
  });

  it('сводка мастера и вид для игрока переносят texture', async () => {
    const scene = await t.addScene('Мост', { texture: 'strong' });
    const record = await getPartyScene(t.party, t.gmUid, scene.id);

    expect((await listPartyScenes(t.party, t.gmUid)).scenes[0]).toMatchObject({
      id: scene.id,
      texture: 'strong',
      visibleToPlayers: false,
    });
    const view = toDisplaySceneView(record);
    expect(view).toMatchObject({ id: scene.id, texture: 'strong' });
    const playerRecord = toPlayerSceneRecord(view, {
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
    expect(playerRecord).toMatchObject({
      v: 11,
      id: scene.id,
      texture: 'strong',
      visibleToPlayers: true,
    });
  });
});
