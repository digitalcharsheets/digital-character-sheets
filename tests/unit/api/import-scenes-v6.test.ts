import { describe, expect, it } from 'vitest';

import {
  createPartyScene,
  getPartyScene,
  readPartyRecord,
  updatePartyScene,
} from '@/lib/parties';
import {
  parseSceneValue,
  SCENE_SCHEMA_VERSION,
  type ScenePrimitive,
  type SceneToken,
} from '@/lib/scene';

import { registerAs } from '@tests/support/api-auth';
import { meta } from '@tests/support/export-fixtures';
import { importAs } from '@tests/support/export-import-api';
import {
  exportPartyTable,
  importedScenes,
  importPortableTable,
  newParty,
  sceneByName,
  sceneInput,
  setupImportLayoutEnv,
} from '@tests/support/import-layout-fixtures';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';
import {
  makeLayoutScene,
  makeLayoutTable,
} from '@tests/support/portable-layout-fixtures';

/**
 * Импорт сцен: 5.4 сохраняет `path` и `groupId` (schema v6), а старые 5.3-
 * стол и бэкап с v5-содержимым сцен поднимаются до v6 lenient-чтением
 * (`upgradeSceneV5`) и не теряют геометрию/токены.
 */

setupImportLayoutEnv();

const GROUP_A = 'grp_0000000001';
const GROUP_B = 'grp_0000000002';

function curvePrimitives(): ScenePrimitive[] {
  return [
    {
      id: 'sp_0000000001',
      kind: 'path',
      role: 'wall',
      opacity: 1,
      points: [
        { x: 1, y: 1 },
        { x: 3, y: 2 },
        { x: 5, y: 1 },
      ],
      closed: false,
      width: 0.3,
      groupId: GROUP_A,
      dash: true,
      dashSpacing: 2,
      label: 'Стена',
    },
    {
      id: 'sp_0000000002',
      kind: 'path',
      role: 'water',
      opacity: 0.8,
      points: [
        { x: 6, y: 6 },
        { x: 10, y: 6 },
        { x: 10, y: 9 },
      ],
      closed: true,
      groupId: GROUP_B,
    },
    {
      id: 'sp_0000000003',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 12,
      y: 2,
      w: 3,
      h: 2,
      groupId: GROUP_A,
    },
    {
      id: 'sp_0000000004',
      kind: 'label',
      x: 2,
      y: 3,
      text: 'Вход',
      opacity: 1,
      groupId: GROUP_A,
    },
  ];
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

/** 5.3-стол с v5-сценами: глава + одна сцена с геометрией вне шага 0.5. */
function legacyTable53() {
  return makeLayoutTable({
    systemId: PARTY_TEST_SYSTEM,
    chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
    locations: [],
    scenes: [
      {
        ...makeLayoutScene('Старый зал', { chapterRef: 'chapter1' }),
        primitives: [
          {
            id: 'sp_0000000001',
            kind: 'rect',
            role: 'floor',
            opacity: 0.9,
            x: 1.3,
            y: 2.2,
            w: 2.7,
            h: 3.1,
            label: 'Зал',
          },
          {
            id: 'sp_0000000002',
            kind: 'polyline',
            role: 'wall',
            opacity: 1,
            points: [
              { x: 0.2, y: 0.3 },
              { x: 5.7, y: 1.2 },
            ],
            width: 0.35,
            dash: true,
          },
          {
            id: 'sp_0000000003',
            kind: 'label',
            x: 3.3,
            y: 5.6,
            text: 'Вход',
            opacity: 1,
          },
        ],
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
        visibleToPlayers: true,
      },
    ],
    activeSceneIndex: 0,
  });
}

describe('POST /api/import: сцены v6 и совместимость 5.3', () => {
  it('5.4 roundtrip: экспорт и импорт сохраняют path и groupId', async () => {
    const owner = await registerAs('imp-v6-roundtrip');
    const party = await newParty(owner.uid);
    const created = await createPartyScene(
      party,
      owner.uid,
      sceneInput('Кривые'),
    );
    await updatePartyScene(
      party,
      owner.uid,
      created.id,
      {
        primitives: curvePrimitives(),
        tokens: curveTokens(),
        visibleToPlayers: true,
      },
      created.rev,
    );

    const table = await exportPartyTable(owner.cookie, party.id);
    expect(table.scenes).toHaveLength(1);
    expect(table.scenes![0].primitives).toEqual(curvePrimitives());
    // В файл не уходят серверные поля сцены и версия схемы.
    expect(table.scenes![0]).not.toHaveProperty('v');
    expect(table.scenes![0]).not.toHaveProperty('id');
    expect(table.scenes![0]).not.toHaveProperty('rev');
    const json = JSON.stringify(table);
    expect(json).toContain('"kind":"path"');
    expect(json).toContain('"groupId":"grp_0000000001"');
    expect(json).toContain('"closed":true');

    const second = await registerAs('imp-v6-roundtrip-second');
    const { body, party: imported } = await importPortableTable(
      second.cookie,
      table,
    );
    expect(body.warnings).toEqual([{ code: 'copy_on_repeat' }]);
    expect(SCENE_SCHEMA_VERSION).toBe(6);

    const scene = await sceneByName(imported, second.uid, 'Кривые');
    expect(scene.v).toBe(6);
    expect(scene.visibleToPlayers).toBe(true);
    expect(scene.primitives).toEqual(curvePrimitives());
    expect(scene.tokens).toEqual(curveTokens());
    // Импортированная сцена проходит строгий серверный разбор v6.
    expect(parseSceneValue(scene, null, true).primitives).toEqual(
      curvePrimitives(),
    );
  });

  it('5.3-стол с v5-сценами импортируется и поднимается до v6', async () => {
    const owner = await registerAs('imp-v5-upgrade');
    const response = await importAs(owner.cookie, {
      metadata: meta('table', { version: '5.3' }),
      table: legacyTable53(),
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.tables).toHaveLength(1);
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'scene_restore_failed' }),
    );

    const imported = (await readPartyRecord(body.tables[0].id))!;
    const { list, byName } = await importedScenes(imported, owner.uid);
    expect(list.scenes).toHaveLength(1);
    expect(imported.chapters).toMatchObject([{ name: 'Акт I', order: 0 }]);
    const scene = byName.get('Старый зал')!;
    expect(scene.v).toBe(6);
    expect(scene.chapterId).toBe(imported.chapters[0].id);
    expect(scene.visibleToPlayers).toBe(true);
    // Геометрия старого бэкапа нормализована, а не потеряна.
    expect(scene.primitives).toMatchObject([
      { id: 'sp_0000000001', kind: 'rect', x: 1.5, y: 2, w: 2.5, h: 3 },
      {
        id: 'sp_0000000002',
        kind: 'polyline',
        role: 'wall',
        width: 0.35,
        dash: true,
        points: [
          { x: 0, y: 0.5 },
          { x: 5.5, y: 1 },
        ],
      },
      { id: 'sp_0000000003', kind: 'label', x: 3.5, y: 5.5, text: 'Вход' },
    ]);
    expect(scene.tokens).toMatchObject([
      {
        id: 'tk_0000000001',
        kind: 'npc',
        label: 'Страж',
        x: 1.5,
        y: 3,
        size: 2,
        visible: true,
        showHp: false,
      },
    ]);
    // Шаг 5→6 не добавляет новых полей schema v6.
    expect(JSON.stringify(scene)).not.toContain('groupId');
    expect(JSON.stringify(scene)).not.toContain('"kind":"path"');
    expect(parseSceneValue(scene, null, true).v).toBe(6);
  });

  it('5.3-бэкап с v5-сценами импортируется и поднимается до v6', async () => {
    const owner = await registerAs('imp-v5-backup');
    const response = await importAs(owner.cookie, {
      metadata: meta('backup', {
        version: '5.3',
        characterCount: 0,
        tableCount: 1,
      }),
      characters: [],
      tables: [legacyTable53()],
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.tables).toHaveLength(1);

    const imported = (await readPartyRecord(body.tables[0].id))!;
    const { list } = await importedScenes(imported, owner.uid);
    expect(list.scenes).toHaveLength(1);
    const scene = await getPartyScene(imported, owner.uid, list.scenes[0].id);
    expect(scene.v).toBe(6);
    expect(scene.chapterId).toBe(imported.chapters[0].id);
    expect(scene.primitives).toHaveLength(3);
    expect(scene.tokens).toHaveLength(1);
    expect(parseSceneValue(scene, null, true).v).toBe(6);
  });
});
