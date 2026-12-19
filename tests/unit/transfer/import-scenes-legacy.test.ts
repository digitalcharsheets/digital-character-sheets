import { describe, expect, it } from 'vitest';

import { getPartyScene, readPartyRecord } from '@/lib/parties';
import { parseSceneValue } from '@/lib/scene';

import { registerAs } from '@tests/support/api-auth';
import { meta } from '@tests/support/export-fixtures';
import { importAs } from '@tests/support/export-import-api';
import {
  importedScenes,
  setupImportLayoutEnv,
} from '@tests/support/import-layout-fixtures';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';
import {
  makeLayoutScene,
  makeLayoutTable,
} from '@tests/support/portable-layout-fixtures';

/**
 * Импорт старых portable-сцен: 5.0–5.3 несли v5-содержимое, импорт поднимает
 * его цепочкой v5→v6→v8→v9→v10→v11 с `texture: 'off'`; геометрия старого бэкапа
 * нормализуется к сетке 0.5 (`import-geometry`), а v5-сцены не получают
 * path/groupId/matrix.
 */

setupImportLayoutEnv();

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

describe('POST /api/import: старые 5.0–5.3 сцены поднимаются до v11', () => {
  it.each(['5.3', '5.2', '5.1', '5.0'])(
    '%s-стол с v5-сценами импортируется и поднимается до v11',
    async (version) => {
      const owner = await registerAs(`imp-v5-upgrade-${version}`);
      const response = await importAs(owner.cookie, {
        metadata: meta('table', { version }),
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
      expect(scene.v).toBe(11);
      expect(scene.texture).toBe('off');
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
      // v5-сцены не содержали path/groupId/matrix — апгрейд их не выдумывает.
      expect(JSON.stringify(scene)).not.toContain('groupId');
      expect(JSON.stringify(scene)).not.toContain('"kind":"path"');
      expect(JSON.stringify(scene)).not.toContain('"matrix"');
      expect(parseSceneValue(scene, null, true).v).toBe(11);
    },
  );

  it('5.3-бэкап с v5-сценами импортируется и поднимается до v11', async () => {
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
    expect(scene.v).toBe(11);
    expect(scene.texture).toBe('off');
    expect(scene.chapterId).toBe(imported.chapters[0].id);
    expect(scene.primitives).toHaveLength(3);
    expect(scene.tokens).toHaveLength(1);
    expect(parseSceneValue(scene, null, true).v).toBe(11);
  });
});
