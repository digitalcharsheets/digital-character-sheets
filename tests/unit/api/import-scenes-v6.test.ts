import { describe, expect, it } from 'vitest';

import { getPartyScene, updatePartyScene } from '@/lib/parties';
import {
  parseSceneValue,
  SCENE_SCHEMA_VERSION,
  type ScenePathPrimitive,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';
import { newPortalId } from '@/lib/storage/shared';

import { registerAs } from '@tests/support/api-auth';
import {
  createChapterLocation,
  createPlacedScene,
  exportPartyTable,
  importedScenes,
  importLegacyTable,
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
  v8MatrixScenePrimitives,
} from '@tests/support/import-scenes-helpers';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';
import { makeLayoutScene } from '@tests/support/portable-layout-fixtures';

/**
 * Импорт сцен: 5.8 сохраняет v10 (`arc`/`path`/`matrix`/`texture`/порталы и
 * группы токенов), 5.7 (v9) → v10 тождественно, 5.6 (v8) → v10 с off и
 * `matrix`, 5.5 → v10 без `matrix`, 5.4 → v10; 5.0–5.3 — в
 * `tests/unit/transfer/import-scenes-legacy.test.ts`. Импорт 5.7–5.8 и
 * группы токенов в portable — также в `transfer-portable-v58.test.ts`.
 */

setupImportLayoutEnv();

const TOKEN_GROUP = 'grp_0000000009';

/** Те же v7-примитивы, что в portable-тестах, но path — в отдельной группе B. */
function curvePrimitives(): ScenePrimitive[] {
  return v7CurveScenePrimitives({ pathGroupId: GROUP_B });
}

const NPC_BASE = {
  kind: 'npc' as const,
  size: 1 as const,
  visible: true,
  showHp: false,
  groupId: TOKEN_GROUP,
};

/** Токен-группа, отдельная от групп примитивов: состав группы однороден. */
function curveTokens(): SceneToken[] {
  return [
    {
      ...NPC_BASE,
      id: 'tk_0000000001',
      label: 'Страж',
      x: 8,
      y: 8,
      showHp: true,
      manualVitals: { current: 5, max: 10 },
    },
    { ...NPC_BASE, id: 'tk_0000000002', label: 'Второй', x: 10, y: 8 },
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

describe('POST /api/import: сцены v10 (portable 5.8), апгрейд 5.6, 5.5 и 5.4', () => {
  it('5.8 roundtrip: экспорт и импорт сохраняют arc/path L/C/A, fillRule, groupId, texture, порталы и группы токенов', async () => {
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
    expect(exported.texture).toBe('off');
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
    expect(json).toContain(`"groupId":"${TOKEN_GROUP}"`);
    expect(json).toContain('"type":"A"');

    const secondAccount = await registerAs('imp-v7-roundtrip-second');
    const { body, party: imported } = await importPortableTable(
      secondAccount.cookie,
      table,
    );
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);
    expect(SCENE_SCHEMA_VERSION).toBe(10);

    const { byName } = await importedScenes(imported, secondAccount.uid);
    const scene = byName.get('Кривые')!;
    const target = byName.get('Соседний зал')!;
    expect(scene.v).toBe(10);
    expect(scene.texture).toBe('off');
    expect(scene.visibleToPlayers).toBe(true);
    // Точная геометрия не снапится: значения совпадают с исходными; matrix нет.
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
  it('5.4-стол с v6-path импортируется как v10: path → C-контуры, портал и группа целы', async () => {
    const owner = await registerAs('imp-v6-upgrade');
    const { body, party: imported } = await importLegacyTable(
      owner.cookie,
      legacyTable54(),
      '5.4',
    );
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'scene_restore_failed' }),
    );
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'portal_restore_failed' }),
    );
    const { byName } = await importedScenes(imported, owner.uid);
    const scene = byName.get('Зал')!;
    const target = byName.get('Соседний зал')!;
    expect(scene.v).toBe(10);
    expect(scene.texture).toBe('off');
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
    expect(parseSceneValue(scene, null, true).v).toBe(10);
  });

  it('5.8 roundtrip: matrix и texture переносятся без потерь, локальная геометрия не снапится', async () => {
    const owner = await registerAs('imp-v8-matrix');
    const party = await newParty(owner.uid);
    const { location } = await createChapterLocation(party, owner.uid);
    const first = await createPlacedScene(party, owner.uid, 'Матрицы', {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    const fresh = await getPartyScene(party, owner.uid, first.id);
    await updatePartyScene(
      party,
      owner.uid,
      first.id,
      {
        primitives: v8MatrixScenePrimitives(),
        visibleToPlayers: true,
        texture: 'strong',
      },
      fresh.rev,
    );

    const table = await exportPartyTable(owner.cookie, party.id);
    const exported = table.scenes!.find((scene) => scene.name === 'Матрицы')!;
    expect(exported.primitives).toEqual(v8MatrixScenePrimitives());
    expect(exported.texture).toBe('strong');
    expect(JSON.stringify(exported)).toContain('"matrix"');
    expect(JSON.stringify(exported)).toContain('"texture":"strong"');

    const secondAccount = await registerAs('imp-v8-matrix-second');
    const { body, party: imported } = await importPortableTable(
      secondAccount.cookie,
      table,
    );
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);

    const { byName } = await importedScenes(imported, secondAccount.uid);
    const scene = byName.get('Матрицы')!;
    expect(scene.v).toBe(10);
    expect(scene.texture).toBe('strong');
    // Локальная геометрия и матрицы совпадают с исходными (без снапа).
    expect(scene.primitives).toEqual(v8MatrixScenePrimitives());
    expect(parseSceneValue(scene, null, true).primitives).toEqual(
      v8MatrixScenePrimitives(),
    );
  });
  it('5.5-таблица с v7-сценой поднимается до v10 без matrix', async () => {
    const owner = await registerAs('imp-v7-upgrade');
    const table55 = makeTwoSceneLocationTable({
      systemId: PARTY_TEST_SYSTEM,
      scenes: [
        {
          ...makeLayoutScene('Зал'),
          primitives: v7CurveScenePrimitives(),
          portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
        },
        makeLayoutScene('Соседний зал'),
      ],
    });
    const { body, party: imported } = await importLegacyTable(
      owner.cookie,
      table55,
      '5.5',
    );
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'scene_restore_failed' }),
    );
    const { byName } = await importedScenes(imported, owner.uid);
    const scene = byName.get('Зал')!;
    expect(scene.v).toBe(10);
    expect(scene.texture).toBe('off');
    expect(scene.primitives).toEqual(v7CurveScenePrimitives());
    expect(JSON.stringify(scene)).not.toContain('"matrix"');
    expect(parseSceneValue(scene, null, true).v).toBe(10);
    expect(scene.portals).toHaveLength(1);
  });

  it('5.6 с matrix и off-grid локальной геометрией — scene_restore_failed, без тихого снапа', async () => {
    const owner = await registerAs('imp-v8-offgrid');
    const offGrid = {
      id: 'sp_0000000001',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 1.3,
      y: 2.2,
      w: 2.7,
      h: 3.1,
      matrix: [0, 1, -1, 0, 12.5, -1.5],
    };
    const table = makeTwoSceneLocationTable({
      systemId: PARTY_TEST_SYSTEM,
      scenes: [
        {
          ...makeLayoutScene('Смещённая'),
          primitives: [offGrid as unknown as ScenePrimitive],
        },
        makeLayoutScene('Соседний зал'),
      ],
    });
    const { body, party: imported } = await importLegacyTable(
      owner.cookie,
      table,
      '5.6',
    );
    // Off-grid геометрия под матрицей не снапится молча: strict PATCH
    // отклоняет сцену, импорт сообщает warning.
    expect(body.warnings).toContainEqual(
      expect.objectContaining({
        code: 'scene_restore_failed',
        params: expect.objectContaining({ scene: 'Смещённая' }),
      }),
    );
    const { byName } = await importedScenes(imported, owner.uid);
    const broken = byName.get('Смещённая');
    if (broken) {
      expect(broken.v).toBe(10);
      expect(broken.texture).toBe('off');
      expect(broken.primitives).toEqual([]);
    }
  });
});
