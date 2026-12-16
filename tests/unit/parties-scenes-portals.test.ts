import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  createPartyScene,
  getPartyLayout,
  getPartyScene,
  listPartyScenes,
  updatePartyScene,
  type PartyRecordV1,
} from '@/lib/parties';
import { sceneSaveBody, type ScenePortal } from '@/lib/scene';

import { readJson } from '@tests/support';
import { installLayoutTest, LAYOUT_GRID4 } from '@tests/support/layout-service';
import { expectSceneError, scenePath } from '@tests/support/party-scenes';

/**
 * Порталы сцены (v5): хранение в PATCH, кросс-файловая проверка «цель в той
 * же локации, не сама сцена», fail-closed чтение битой раскладки и очистка
 * ссылок при операциях раскладки/удаления. Сцена сама знает только формат;
 * цель и локацию проверяет сервис.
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

/** Поставить сцене порталы через PATCH с актуальной ревизией. */
async function setPortals(
  sceneId: string,
  portals: ScenePortal[],
  party: PartyRecordV1 = t.party,
) {
  const current = await getPartyScene(party, t.gmUid, sceneId);
  return updatePartyScene(party, t.gmUid, sceneId, { portals }, current.rev);
}

describe('PATCH сцены: порталы', () => {
  it('сохраняет порталы в сцене локации; список и сводка их не содержат', async () => {
    const { location, a, b } = await t.locatedScenes();
    const updated = await setPortals(a.id, [portal(b.id)]);
    expect(updated.portals).toEqual([portal(b.id)]);
    expect(updated.rev).toBeGreaterThan(a.rev);

    const read = await getPartyScene(t.party, t.gmUid, a.id);
    expect(read.portals).toEqual([portal(b.id)]);

    const layout = await getPartyLayout(t.party, t.gmUid);
    const layoutScene = layout.scenes.find((scene) => scene.id === a.id)!;
    expect(layoutScene.portals).toEqual([portal(b.id)]);
    expect(layoutScene.locationId).toBe(location.id);

    const list = await listPartyScenes(t.party, t.gmUid);
    const summary = list.scenes.find((scene) => scene.id === a.id)!;
    expect(summary).not.toHaveProperty('portals');
    const listJson = JSON.stringify(list);
    expect(listJson).not.toContain('portals');
    expect(listJson).not.toContain('po_0000000001');

    expect(sceneSaveBody(read).portals).toEqual([portal(b.id)]);
  });

  it('очищает порталы пустым массивом и сохраняет их при правке других полей', async () => {
    const { a, b } = await t.locatedScenes();
    await setPortals(a.id, [portal(b.id)]);

    // Правка имени без поля portals порталы не трогает.
    const current = await getPartyScene(t.party, t.gmUid, a.id);
    const renamed = await updatePartyScene(
      t.party,
      t.gmUid,
      a.id,
      { name: 'Новое имя' },
      current.rev,
    );
    expect(renamed.portals).toEqual([portal(b.id)]);

    const cleared = await setPortals(a.id, []);
    expect(cleared.portals).toBeUndefined();
    expect(
      (await getPartyScene(t.party, t.gmUid, a.id)).portals,
    ).toBeUndefined();
    await expect(getPartyLayout(t.party, t.gmUid)).resolves.toBeDefined();
  });

  it('отбрасывает неизвестные поля портала', async () => {
    const { a, b } = await t.locatedScenes();
    const updated = await setPortals(a.id, [
      { ...portal(b.id), extra: 'drop-me' } as ScenePortal,
    ]);
    expect(updated.portals).toEqual([portal(b.id)]);
    expect(updated.portals?.[0]).not.toHaveProperty('extra');
  });

  it('отклоняет неизвестную цель, саму сцену, другую локацию и сцену в главе', async () => {
    const { chapter, location, a, b } = await t.locatedScenes();

    const unknown = await expectSceneError(
      setPortals(a.id, [portal('sc_0000000009')]),
    );
    expect(unknown).toMatchObject({
      status: 409,
      reason: 'layout_conflict',
      extra: {
        code: 'portal_target_unknown',
        portalId: 'po_0000000001',
        targetSceneId: 'sc_0000000009',
        sceneId: a.id,
        locationId: location.id,
      },
    });

    const self = await expectSceneError(setPortals(a.id, [portal(a.id)]));
    expect(self).toMatchObject({
      status: 409,
      reason: 'layout_conflict',
      extra: { code: 'portal_target_self', targetSceneId: a.id },
    });

    // Цель в другой локации.
    const secondLocation = await t.addLocation(chapter.id, 'Второй зал');
    const inSecond = await t.addScene('D', { grid: LAYOUT_GRID4 });
    await t.placeScene(inSecond.id, {
      kind: 'location',
      locationId: secondLocation.id,
      x: 0,
      y: 0,
    });
    const otherLocation = await expectSceneError(
      setPortals(a.id, [portal(inSecond.id)]),
    );
    expect(otherLocation).toMatchObject({
      status: 409,
      reason: 'layout_conflict',
      extra: {
        code: 'portal_target_mismatch',
        targetSceneId: inSecond.id,
        locationId: location.id,
      },
    });

    // Цель — одиночная сцена в главе (без локации).
    const inChapter = await t.addScene('E', { grid: LAYOUT_GRID4 });
    await t.placeScene(inChapter.id, {
      kind: 'chapter',
      chapterId: chapter.id,
    });
    const chapterTarget = await expectSceneError(
      setPortals(a.id, [portal(inChapter.id)]),
    );
    expect(chapterTarget).toMatchObject({
      status: 409,
      reason: 'layout_conflict',
      extra: { code: 'portal_target_mismatch' },
    });

    // Ни одна отклонённая попытка не записала порталы.
    expect(
      (await getPartyScene(t.party, t.gmUid, a.id)).portals,
    ).toBeUndefined();
    // b осталась нетронутой.
    expect(
      (await getPartyScene(t.party, t.gmUid, b.id)).portals,
    ).toBeUndefined();
  });

  it('порталы допустимы только у сцены в локации', async () => {
    const { location, a } = await t.locatedScenes();
    const standalone = await t.addScene('Одиночная', { grid: LAYOUT_GRID4 });

    const error = await expectSceneError(
      setPortals(standalone.id, [portal(a.id)]),
    );
    expect(error).toMatchObject({
      status: 409,
      reason: 'layout_conflict',
      extra: { code: 'portal_on_non_location', sceneId: standalone.id },
    });
    expect(
      (await getPartyScene(t.party, t.gmUid, standalone.id)).portals,
    ).toBeUndefined();
    expect(location.id).toBeTruthy();
  });

  it('createPartyScene не принимает порталы: их ставят PATCH после размещения', async () => {
    const error = await expectSceneError(
      createPartyScene(t.party, t.gmUid, {
        name: 'С порталом',
        portals: [],
      }),
    );
    expect(error).toMatchObject({ status: 400, reason: 'invalid_payload' });
    const list = await listPartyScenes(t.party, t.gmUid);
    expect(list.scenes.some((scene) => scene.name === 'С порталом')).toBe(
      false,
    );
  });
});

describe('битые порталы в сохранённой раскладке: fail-closed', () => {
  it('getPartyLayout и listPartyScenes отвечают 409 broken_reference с кодом', async () => {
    const { a, b } = await t.locatedScenes();
    await setPortals(a.id, [portal(b.id)]);

    // Имитируем порчу файла в обход сервиса: цель исчезла из сцен.
    const raw = readJson<Record<string, unknown>>(scenePath(t.party.id, a.id));
    raw.portals = [
      { ...portal('sc_0000000009'), targetSceneId: 'sc_0000000009' },
    ];
    fs.writeFileSync(scenePath(t.party.id, a.id), JSON.stringify(raw));

    for (const action of [
      () => getPartyLayout(t.party, t.gmUid),
      () => listPartyScenes(t.party, t.gmUid),
    ]) {
      const error = await expectSceneError(action());
      expect(error).toMatchObject({
        status: 409,
        reason: 'broken_reference',
        extra: {
          code: 'portal_target_unknown',
          sceneId: a.id,
          targetSceneId: 'sc_0000000009',
          portalId: 'po_0000000001',
        },
      });
    }
  });

  it('цель в другой локации в сохранённых данных — broken_reference', async () => {
    const { chapter, a, b } = await t.locatedScenes();
    // Переставляем b во вторую локацию штатно, затем дописываем портал a→b
    // в обход PATCH: только так получается «раскладка цела, портал — нет».
    const secondLocation = await t.addLocation(chapter.id, 'Второй зал');
    await t.placeScene(b.id, {
      kind: 'location',
      locationId: secondLocation.id,
      x: 0,
      y: 0,
    });
    const raw = readJson<Record<string, unknown>>(scenePath(t.party.id, a.id));
    raw.portals = [portal(b.id)];
    fs.writeFileSync(scenePath(t.party.id, a.id), JSON.stringify(raw));

    const error = await expectSceneError(getPartyLayout(t.party, t.gmUid));
    expect(error).toMatchObject({
      status: 409,
      reason: 'broken_reference',
      extra: {
        code: 'portal_target_mismatch',
        sceneId: a.id,
        targetSceneId: b.id,
      },
    });
  });
});
