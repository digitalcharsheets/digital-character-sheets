import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildTableExport } from '@/lib/export-utils';
import { getPartyScene, listPartyScenes, readPartyRecord } from '@/lib/parties';
import type { PortableScene } from '@/lib/portable-table';
import { parseSceneValue } from '@/lib/scene';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import { removeDir, useTempDataDir } from '@tests/support';
import { registerAs } from '@tests/support/api-auth';
import { IMPORT_TEST_DATE, importAs } from '@tests/support/export-import-api';
import { PARTY_TEST_SYSTEM } from '@tests/support/party-fixtures';
import { makePortableTable } from '@tests/support/table-fixtures';

/**
 * Интеграция импорта: старый portable-бэкап с координатами вне шага 0.5
 * (как их пропускал мягкий валидатор) больше не теряет сцену с
 * `scene_restore_failed`: геометрия нормализуется к сетке 0.5, четвертные
 * эллипсы и non-geometry поля сохраняются.
 */

const date = IMPORT_TEST_DATE;
let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  resetAuthRateLimits();
});

afterEach(() => {
  removeDir(dataDir);
});

/** Сцена старого экспорта: все типы примитивов и токенов с не-0.5 шагом. */
function legacyPortableScene(): PortableScene {
  return {
    name: 'Старый бэкап',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: 'off',
    visibleToPlayers: true,
    primitives: [
      {
        id: 'sp_0123456789',
        kind: 'rect',
        role: 'floor',
        opacity: 0.8,
        x: 1.3,
        y: 2.2,
        w: 2.7,
        h: 3.1,
        label: 'Зал',
        dash: true,
        dashSpacing: 2.5,
      },
      {
        id: 'sp_ABCDEFGHJK',
        kind: 'ellipse',
        role: 'water',
        opacity: 1,
        cx: 2.75,
        cy: 2.25,
        rx: 0.75,
        ry: 0.75,
      },
      {
        id: 'sp_0000000004',
        kind: 'ellipse',
        role: 'decor',
        opacity: 1,
        cx: 8,
        cy: 6,
        rx: 2.5,
        ry: 1.8,
      },
      {
        id: 'sp_0000000001',
        kind: 'polygon',
        role: 'hazard',
        opacity: 0.9,
        dash: true,
        dashSpacing: 3,
        points: [
          { x: 1.3, y: 1.2 },
          { x: 5.7, y: 1.2 },
          { x: 5.7, y: 4.6 },
          { x: 1.3, y: 4.6 },
        ],
        holes: [
          [
            { x: 2.2, y: 2.2 },
            { x: 4.8, y: 2.2 },
            { x: 4.8, y: 3.8 },
          ],
        ],
      },
      {
        id: 'sp_0000000002',
        kind: 'polyline',
        role: 'wall',
        opacity: 0.6,
        width: 0.35,
        dash: true,
        points: [
          { x: 0.2, y: 0.2 },
          { x: 23.8, y: 15.7 },
        ],
      },
      {
        id: 'sp_0000000003',
        kind: 'label',
        x: 3.3,
        y: 5.6,
        text: 'Вход',
        opacity: 1,
        size: 2,
      },
    ],
    tokens: [
      {
        id: 'tk_0123456789',
        kind: 'npc',
        label: 'Страж',
        x: 1.3,
        y: 2.8,
        size: 2,
        visible: true,
        showHp: true,
        opacity: 0.7,
        manualVitals: { current: 5, max: 10 },
      },
      {
        id: 'tk_ABCDEFGHJK',
        kind: 'enemy',
        label: 'Второй',
        x: 23.7,
        y: 15.7,
        size: 2,
        visible: false,
        showHp: false,
      },
      {
        id: 'tk_0000000001',
        kind: 'enemy',
        label: 'Третий',
        x: 0.2,
        y: 0.2,
        size: 3,
        visible: true,
        showHp: false,
      },
    ],
  } as unknown as PortableScene;
}

describe('импорт старого экспорта с геометрией вне шага 0.5', () => {
  it('нормализует геометрию, сохраняет четвертные эллипсы и поля сцены', async () => {
    const table = makePortableTable({
      systemId: PARTY_TEST_SYSTEM,
      grants: [],
      notes: [],
      shared: [],
      journal: [],
      chapters: [],
      locations: [],
      scenes: [legacyPortableScene()],
      activeSceneIndex: 0,
    });
    const owner = await registerAs('imp-scene-snap');
    const response = await importAs(
      owner.cookie,
      buildTableExport(table, date),
    );
    expect(response.status).toBe(200);
    const body = await response.json();

    expect(body.tables).toHaveLength(1);
    expect(body.warnings).not.toContainEqual(
      expect.objectContaining({ code: 'scene_restore_failed' }),
    );

    const importedParty = (await readPartyRecord(body.tables[0].id))!;
    const list = await listPartyScenes(importedParty, owner.uid);
    expect(list.scenes).toHaveLength(1);
    expect(importedParty.activeSceneId).toBe(list.scenes[0].id);

    const scene = await getPartyScene(
      importedParty,
      owner.uid,
      list.scenes[0].id,
    );
    expect(scene.name).toBe('Старый бэкап');
    expect(scene.visibleToPlayers).toBe(true);
    expect(scene.primitives.map((primitive) => primitive.id)).toEqual([
      'sp_0123456789',
      'sp_ABCDEFGHJK',
      'sp_0000000004',
      'sp_0000000001',
      'sp_0000000002',
      'sp_0000000003',
    ]);

    // rect: x/y/w/h на сетке, стиль и подпись целы.
    expect(scene.primitives[0]).toMatchObject({
      kind: 'rect',
      role: 'floor',
      opacity: 0.8,
      x: 1.5,
      y: 2,
      w: 2.5,
      h: 3,
      label: 'Зал',
      dash: true,
      dashSpacing: 2.5,
    });
    // Законный четвертный эллипс не тронут.
    expect(scene.primitives[1]).toMatchObject({
      kind: 'ellipse',
      cx: 2.75,
      cy: 2.25,
      rx: 0.75,
      ry: 0.75,
    });
    // Не-сеточная рамка пересобрана: 4.2…7.8 → 4…8.
    expect(scene.primitives[2]).toMatchObject({
      kind: 'ellipse',
      role: 'decor',
      cx: 8,
      cy: 6,
      rx: 2.5,
      ry: 2,
    });
    // polygon: точки и дырка на сетке, порядок/роль/пунктир целы.
    expect(scene.primitives[3]).toMatchObject({
      kind: 'polygon',
      role: 'hazard',
      opacity: 0.9,
      dash: true,
      dashSpacing: 3,
      points: [
        { x: 1.5, y: 1 },
        { x: 5.5, y: 1 },
        { x: 5.5, y: 4.5 },
        { x: 1.5, y: 4.5 },
      ],
      holes: [
        [
          { x: 2, y: 2 },
          { x: 5, y: 2 },
          { x: 5, y: 4 },
        ],
      ],
    });
    expect(scene.primitives[4]).toMatchObject({
      kind: 'polyline',
      role: 'wall',
      opacity: 0.6,
      width: 0.35,
      dash: true,
      points: [
        { x: 0, y: 0 },
        { x: 24, y: 15.5 },
      ],
    });
    expect(scene.primitives[5]).toMatchObject({
      kind: 'label',
      x: 3.5,
      y: 5.5,
      text: 'Вход',
      size: 2,
    });

    // Токены: x/y на сетке с учётом размера, остальные поля целы.
    expect(scene.tokens.map((token) => token.id)).toEqual([
      'tk_0123456789',
      'tk_ABCDEFGHJK',
      'tk_0000000001',
    ]);
    expect(scene.tokens[0]).toMatchObject({
      kind: 'npc',
      label: 'Страж',
      x: 1.5,
      y: 3,
      size: 2,
      visible: true,
      showHp: true,
      opacity: 0.7,
      manualVitals: { current: 5, max: 10 },
    });
    expect(scene.tokens[1]).toMatchObject({
      kind: 'enemy',
      label: 'Второй',
      x: 22,
      y: 14,
      size: 2,
      visible: false,
      showHp: false,
    });
    expect(scene.tokens[2]).toMatchObject({
      kind: 'enemy',
      label: 'Третий',
      x: 0,
      y: 0,
      size: 3,
    });

    // Итоговая сцена проходит строгий серверный разбор (не только мягкое чтение).
    expect(parseSceneValue(scene, null, true).primitives).toHaveLength(6);
  });
});
