import { describe, expect, it } from 'vitest';

import {
  getPartyScene,
  readPartyRecord,
  updatePartyScene,
} from '@/lib/parties';
import {
  parseSceneValue,
  SCENE_SCHEMA_VERSION,
  type ScenePathPrimitive,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';
import { newPortalId } from '@/lib/storage/shared';

import { registerAs } from '@tests/support/api-auth';
import { meta } from '@tests/support/export-fixtures';
import { importAs } from '@tests/support/export-import-api';
import {
  createChapterLocation,
  createPlacedScene,
  exportPartyTable,
  importedScenes,
  importPortableTable,
  newParty,
  setupImportLayoutEnv,
} from '@tests/support/import-layout-fixtures';
import {
  SCENE_GROUP_ID as GROUP_A,
  SCENE_GROUP_ID_B as GROUP_B,
  makeTwoSceneLocationTable,
  V6_PATH_SNAPPED_POINTS,
  v6PathPrimitive,
  v7CurveScenePrimitives,
} from '@tests/support/import-scenes-helpers';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';
import { makeLayoutScene } from '@tests/support/portable-layout-fixtures';

/**
 * Импорт сцен: 5.5 сохраняет v7 без потерь (`arc`, `path` L/C/A, `fillRule`,
 * `groupId`, порталы; off-grid не снапится), 5.4 с v6-сценами поднимается до
 * v7 (`path` anchors → C-контуры). Совместимость 5.0–5.3 (v5→v6→v7) и
 * 5.3-бэкап — в `tests/unit/transfer/import-scenes-legacy.test.ts`.
 */

setupImportLayoutEnv();

/** Те же v7-примитивы, что в portable-тестах, но path — в отдельной группе B. */
function curvePrimitives(): ScenePrimitive[] {
  return v7CurveScenePrimitives({ pathGroupId: GROUP_B });
}

function curveTokens(): SceneToken[] {
  return [
    {
      id: 'tk_0000000001',
      kind: 'npc',
      label: 'Страж',
      x: 8,
      y: 8,
      size: 1,
      visible: true,
      showHp: true,
      manualVitals: { current: 5, max: 10 },
    },
  ];
}

/** 5.4-стол: v6-сцены (старый path с anchors) в локации с порталом. */
function legacyTable54() {
  const legacyPath = v6PathPrimitive({
    id: 'sp_0000000001',
    opacity: 1,
    width: 0.35,
    groupId: GROUP_A,
    dash: true,
  });
  const legacyRect = {
    id: 'sp_0000000002',
    kind: 'rect',
    role: 'floor',
    opacity: 0.9,
    x: 1.3,
    y: 2.2,
    w: 2.7,
    h: 3.1,
    label: 'Зал',
  } as unknown as ScenePrimitive;
  return makeTwoSceneLocationTable({
    systemId: PARTY_TEST_SYSTEM,
    scenes: [
      {
        ...makeLayoutScene('Зал'),
        primitives: [legacyPath, legacyRect],
        tokens: [
          {
            id: 'tk_0000000001',
            kind: 'npc',
            label: 'Страж',
            x: 1.3,
            y: 2.8,
            size: 2,
            visible: true,
            showHp: false,
          },
        ],
        portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
      },
      makeLayoutScene('Соседний зал'),
    ],
  });
}

describe('POST /api/import: сцены v7 (portable 5.5) и апгрейд 5.4', () => {
  it('5.5 roundtrip: экспорт и импорт сохраняют arc/path L/C/A, fillRule, groupId, порталы', async () => {
    const owner = await registerAs('imp-v7-roundtrip');
    const party = await newParty(owner.uid);
    const { location } = await createChapterLocation(party, owner.uid);
    const first = await createPlacedScene(party, owner.uid, 'Кривые', {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    const second = await createPlacedScene(party, owner.uid, 'Соседний зал', {
      kind: 'location',
      locationId: location.id,
      x: 24,
      y: 0,
    });
    const fresh = await getPartyScene(party, owner.uid, first.id);
    await updatePartyScene(
      party,
      owner.uid,
      first.id,
      {
        primitives: curvePrimitives(),
        tokens: curveTokens(),
        portals: [
          {
            id: newPortalId(),
            targetSceneId: second.id,
            x: 12.5,
            y: 6.5,
            label: 'Выход',
          },
        ],
        visibleToPlayers: true,
      },
      fresh.rev,
    );

    const table = await exportPartyTable(owner.cookie, party.id);
    expect(table.scenes).toHaveLength(2);
    const exported = table.scenes!.find((scene) => scene.name === 'Кривые')!;
    expect(exported.primitives).toEqual(curvePrimitives());
    const targetIndex = table.scenes!.findIndex(
      (scene) => scene.name === 'Соседний зал',
    );
    expect(exported.portals).toEqual([
      { targetSceneIndex: targetIndex, x: 12.5, y: 6.5, label: 'Выход' },
    ]);
    // В файл не уходят серверные поля сцены и версия схемы.
    expect(exported).not.toHaveProperty('v');
    expect(exported).not.toHaveProperty('id');
    expect(exported).not.toHaveProperty('rev');
    const json = JSON.stringify(table);
    expect(json).toContain('"kind":"arc"');
    expect(json).toContain('"fillRule":"evenodd"');
    expect(json).toContain(`"groupId":"${GROUP_A}"`);
    expect(json).toContain('"type":"A"');

    const secondAccount = await registerAs('imp-v7-roundtrip-second');
    const { body, party: imported } = await importPortableTable(
      secondAccount.cookie,
      table,
    );
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);
    expect(SCENE_SCHEMA_VERSION).toBe(7);

    const { byName } = await importedScenes(imported, secondAccount.uid);
    const scene = byName.get('Кривые')!;
    const target = byName.get('Соседний зал')!;
    expect(scene.v).toBe(7);
    expect(scene.visibleToPlayers).toBe(true);
    // Точная геометрия v7 не снапится: значения совпадают с исходными.
    expect(scene.primitives).toEqual(curvePrimitives());
    expect(scene.tokens).toEqual(curveTokens());
    expect(scene.portals).toEqual([
      {
        id: expect.stringMatching(/^po_[0-9A-HJKMNP-TV-Z]{10}$/),
        targetSceneId: target.id,
        x: 12.5,
        y: 6.5,
        label: 'Выход',
      },
    ]);
    expect(parseSceneValue(scene, null, true).primitives).toEqual(
      curvePrimitives(),
    );
  });

  it('5.4-стол с v6-path импортируется как v7: path → C-контуры, портал и группа целы', async () => {
    const owner = await registerAs('imp-v6-upgrade');
    const response = await importAs(owner.cookie, {
      metadata: meta('table', { version: '5.4' }),
      table: legacyTable54(),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.tables).toHaveLength(1);
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'scene_restore_failed' }),
    );
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'portal_restore_failed' }),
    );

    const imported = (await readPartyRecord(body.tables[0].id))!;
    const { byName } = await importedScenes(imported, owner.uid);
    const scene = byName.get('Зал')!;
    const target = byName.get('Соседний зал')!;
    expect(scene.v).toBe(7);
    // Старые формы снапнуты к 0.5, v6-path поднят в C-контур v7.
    expect(scene.primitives).toHaveLength(2);
    expect(scene.primitives[1]).toMatchObject({
      id: 'sp_0000000002',
      kind: 'rect',
      x: 1.5,
      y: 2,
      w: 2.5,
      h: 3,
    });
    const path = scene.primitives.find(
      (primitive) => primitive.kind === 'path',
    ) as ScenePathPrimitive;
    expect(path).toMatchObject({
      id: 'sp_0000000001',
      role: 'wall',
      fillRule: 'evenodd',
      width: 0.35,
      groupId: GROUP_A,
      dash: true,
    });
    expect(path).not.toHaveProperty('points');
    expect(path).not.toHaveProperty('closed');
    expect(path.contours).toHaveLength(1);
    expect(path.contours[0]).toMatchObject({
      closed: false,
      start: V6_PATH_SNAPPED_POINTS[0],
    });
    expect(path.contours[0].segments).toHaveLength(2);
    expect(path.contours[0].segments.map((segment) => segment.type)).toEqual([
      'C',
      'C',
    ]);
    expect(scene.tokens).toMatchObject([
      { id: 'tk_0000000001', kind: 'npc', x: 1.5, y: 3, size: 2 },
    ]);
    expect(scene.portals).toEqual([
      {
        id: expect.stringMatching(/^po_[0-9A-HJKMNP-TV-Z]{10}$/),
        targetSceneId: target.id,
        x: 12.5,
        y: 6.5,
        label: 'Выход',
      },
    ]);
    expect(parseSceneValue(scene, null, true).v).toBe(7);
  });
});
