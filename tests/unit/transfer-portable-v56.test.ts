import { describe, expect, it } from 'vitest';

import { parseExportPayload, type ParseExportResult } from '@/lib/export-utils';
import { parsePortableTable, type PortableScene } from '@/lib/portable-table';
import { SCENE_SCHEMA_VERSION } from '@/lib/scene';

import { meta } from '@tests/support/export-fixtures';
import {
  SCENE_GROUP_ID as GROUP_ID,
  makeTwoSceneLocationTable,
  v6PathPrimitive,
  v7CurveScenePrimitives,
  v8MatrixScenePrimitives,
} from '@tests/support/import-scenes-helpers';
import {
  makeLayoutFields,
  makeLayoutScene,
  makeLayoutTable,
} from '@tests/support/portable-layout-fixtures';
import { makePortableTable } from '@tests/support/table-fixtures';

/**
 * Portable 5.6 читается и поднимается до v11 с `texture: 'off'`: 5.6 несёт
 * v8-сцены (`arc`, `path`-контуры L/C/A, `fillRule`, `groupId`, `matrix`,
 * порталы), 5.5 — v7, 5.4 — v6; поля `texture` в 5.0–5.6 не было, поэтому
 * даже случайное значение в старом файле не читается — сцена получает `off`
 * (как после `data:upgrade` 8→9→10→11). Формат 5.9, обязательная `texture`,
 * группы токенов, `width` новых фигур и round-trip `v11+texture+matrix` — в
 * `transfer-portable-v59.test.ts`.
 */

const DATE = new Date('2026-12-10T00:00:00.000Z');

function parseTable(
  table: unknown,
  version: string,
): ReturnType<typeof parseExportPayload> {
  return parseExportPayload(
    {
      metadata: meta('table', { version }),
      table: JSON.parse(JSON.stringify(table)),
    },
    DATE,
  );
}

/** 5.6-сцена без `texture`: в формате 5.6 такого поля не было. */
function scene56(
  name: string,
  overrides: Record<string, unknown> = {},
): PortableScene {
  const scene = {
    ...makeLayoutScene(name),
    ...overrides,
  } as unknown as Record<string, unknown>;
  delete scene.texture;
  return scene as unknown as PortableScene;
}

function legacyTable(): Record<string, unknown> {
  const base = makeLayoutFields();
  return makeLayoutTable({
    ...base,
    scenes: [
      { ...scene56('Пролог', { chapterRef: 'chapter1' }), texture: 'soft' },
      { ...scene56('Зал', { chapterRef: undefined }), texture: 'strong' },
    ],
  });
}

describe('portable 5.6 и старые 5.0–5.6: чтение и texture off', () => {
  it('5.6-таблица с arc/path/matrix и порталом проходит parseExportPayload; texture → off', () => {
    const portalTable = makeTwoSceneLocationTable({
      systemId: 'test-system',
      scenes: [
        {
          ...scene56('Зал'),
          primitives: v8MatrixScenePrimitives(),
          portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
        },
        scene56('Соседний зал'),
      ],
    });
    const parsed = parseTable(portalTable, '5.6');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.6');
    const scenes = parsed.tables[0].scenes ?? [];
    expect(scenes[0].primitives).toEqual(v8MatrixScenePrimitives());
    expect(scenes[0].portals).toEqual([
      { targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' },
    ]);
    // `texture` в 5.6 не существует: сцена получает off, как после 8→9→10.
    expect(scenes.map((scene) => scene.texture)).toEqual(['off', 'off']);
    expect(SCENE_SCHEMA_VERSION).toBe(12);

    const parsedPortable = parsePortableTable(
      JSON.parse(JSON.stringify(portalTable)),
      'Стол',
      { formatVersion: '5.6' },
    );
    expect(parsedPortable.ok).toBe(true);
    expect(parsedPortable.table!.scenes?.[0].texture).toBe('off');
    expect(parsedPortable.table!.scenes?.[0].primitives).toEqual(
      v8MatrixScenePrimitives(),
    );
  });

  it('5.5-таблица с v7 arc/path читается как есть: апгрейд до v11 — на импорте', () => {
    const portalTable = makeTwoSceneLocationTable({
      systemId: 'test-system',
      scenes: [
        {
          ...scene56('Зал'),
          primitives: v7CurveScenePrimitives(),
          portals: [{ targetSceneIndex: 1, x: 12.5, y: 6.5, label: 'Выход' }],
        },
        scene56('Соседний зал'),
      ],
    });
    const parsed = parseTable(portalTable, '5.5');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.5');
    const scenes = parsed.tables[0].scenes ?? [];
    expect(scenes[0].primitives).toEqual(v7CurveScenePrimitives());
    expect(JSON.stringify(scenes)).not.toContain('"matrix"');
    expect(scenes.map((scene) => scene.texture)).toEqual(['off', 'off']);

    const parsedPortable = parsePortableTable(
      JSON.parse(JSON.stringify(portalTable)),
      'Стол',
      { formatVersion: '5.5' },
    );
    expect(parsedPortable.ok).toBe(true);
    expect(parsedPortable.table!.scenes?.[0].primitives).toEqual(
      v7CurveScenePrimitives(),
    );
  });

  it('5.4-таблица с v6-path читается как есть: апгрейд — на импорте', () => {
    const legacyPath = v6PathPrimitive({
      id: 'sp_0000000001',
      opacity: 1,
      width: 0.3,
      groupId: GROUP_ID,
    });
    const table = makeLayoutTable({
      chapters: [],
      locations: [],
      scenes: [
        {
          ...scene56('Зал'),
          primitives: [legacyPath],
        },
      ],
      activeSceneIndex: 0,
    });
    const parsed = parseTable(table, '5.4');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.metadata.version).toBe('5.4');
    // Парсер файла не конвертирует сцены: v6-форма остаётся до import-layout.
    expect(parsed.tables[0].scenes?.[0].primitives).toEqual([legacyPath]);
    expect(parsed.tables[0].scenes?.[0].texture).toBe('off');
    const json = JSON.stringify(parsed.tables);
    expect(json).toContain('"points"');
    expect(json).not.toContain('"contours"');
    expect(json).not.toContain('"fillRule"');
  });

  it('5.3-стол с v5-сценами и холстом принимается; 5.4/5.5/5.6 требуют холст', () => {
    const v5Primitives = [
      {
        id: 'sp_0000000001',
        kind: 'polygon',
        role: 'floor',
        opacity: 1,
        points: [
          { x: 0, y: 0 },
          { x: 4, y: 0 },
          { x: 4, y: 3 },
        ],
      },
      {
        id: 'sp_0000000002',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
        ],
        width: 0.24,
      },
    ];
    const withCanvas = makeLayoutTable({
      chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
      locations: [
        {
          ref: 'location1',
          chapterRef: 'chapter1',
          name: 'Замок',
          order: 0,
          cols: 48,
          rows: 32,
          grid: { unit: 'ft', size: 5 },
          background: 'stone-dark',
          scenes: [{ sceneIndex: 1, x: 0, y: 0 }],
        },
      ],
      scenes: [
        {
          ...scene56('Старый зал', { chapterRef: 'chapter1' }),
          primitives: v5Primitives as unknown as PortableScene['primitives'],
        },
        makeLayoutScene('Зал'),
      ],
      activeSceneIndex: 0,
    });
    const old = parseTable(withCanvas, '5.3');
    expect(old.ok).toBe(true);
    if (!old.ok) return;
    expect(old.metadata.version).toBe('5.3');
    expect(old.tables[0].scenes?.[0].primitives).toEqual(v5Primitives);
    expect(old.tables[0].scenes?.[0].texture).toBe('off');

    // 5.4–5.6 — тот же контракт холста, что 5.3: без cols/rows — ошибка.
    const withoutCanvas = makeLayoutTable({
      chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
      locations: [
        {
          ref: 'location1',
          chapterRef: 'chapter1',
          name: 'Замок',
          order: 0,
          grid: { unit: 'ft', size: 5 },
          background: 'stone-dark',
          scenes: [{ sceneIndex: 0, x: 0, y: 0 }],
        },
      ],
      scenes: [scene56('Зал')],
      activeSceneIndex: 0,
    });
    for (const version of ['5.4', '5.5', '5.6']) {
      const modern = parseTable(withoutCanvas, version);
      expect(modern.ok, version).toBe(false);
      if (modern.ok) continue;
      expect(modern.reason, version).toBe('invalid_table');
      expect(modern.error, version).toContain('холст локации обязателен');
    }

    // 5.2 без холста получает легаси-холст по bbox (48×32 для сцены 24×16).
    const legacy = parseTable(withoutCanvas, '5.2');
    expect(legacy.ok).toBe(true);
    if (legacy.ok) {
      expect(legacy.tables[0].locations[0]).toMatchObject({
        cols: 48,
        rows: 32,
      });
    }
  });

  it('старые 5.0–5.6: чужое texture в файле не читается — сцены получают off', () => {
    for (const version of ['5.0', '5.1', '5.2', '5.3', '5.4', '5.5', '5.6']) {
      const parsed = parseTable(legacyTable(), version);
      expect(parsed.ok, version).toBe(true);
      if (!parsed.ok) continue;
      expect(parsed.metadata.version, version).toBe(version);
      expect(
        parsed.tables[0].scenes?.map((scene) => scene.texture),
        version,
      ).toEqual(['off', 'off']);
    }
  });

  it('принимает 5.0–5.11, отклоняет 5.12+, чужие мажоры', () => {
    const table = makePortableTable();
    for (const version of [
      '5.0',
      '5.1',
      '5.2',
      '5.3',
      '5.4',
      '5.5',
      '5.6',
      '5.7',
      '5.8',
      '5.9',
      '5.10',
      '5.11',
    ]) {
      const parsed = parseTable(table, version);
      expect(parsed.ok, version).toBe(true);
      if (parsed.ok) expect(parsed.metadata.version, version).toBe(version);
    }
    for (const version of ['5.12', '6.0', '4.1']) {
      const parsed: ParseExportResult = parseTable(table, version);
      expect(parsed.ok, version).toBe(false);
      if (parsed.ok) continue;
      expect(parsed.reason, version).toBe('unsupported_version');
      expect(parsed.error, version).toContain('5.x');
    }
  });
});
