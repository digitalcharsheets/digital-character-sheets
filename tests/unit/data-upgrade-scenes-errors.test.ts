import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  BASELINE_SCENE_ID,
  makeSceneV1,
  makeSceneV2,
  makeSceneV3,
  makeSceneV4,
  makeSceneV5,
  makeSceneV6,
  makeSceneV7,
  makeSceneV8,
  makeSceneV9,
  makeSceneV10,
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
} from '@tests/support/data-upgrade-fixtures';
import {
  LOCATED_SCENE_LOCATION_ID,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';
import {
  expectSceneApplyRejected,
  expectSceneRefused,
  scenePortal,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Сцены: ошибки версий (ниже/выше/без версии; v11+ — новее цели 10), `folder` в
 * v4/v6/v7/v8/v9, порталы в v4 и невалидные порталы v5/v6/v7 (форма, координаты,
 * подпись, цель, локация, кросс-файловая целостность), невалидные родители,
 * родитель в v3, битая структура v2/v3/v6/v7, нечитаемый JSON — ошибка без
 * записи и без частичных изменений. Локальные инварианты порталов v5 — в
 * `data-upgrade-scenes-v5.test.ts`; развёрнутые таблицы битых path/arc — в
 * `data-upgrade-scenes-v6-errors.test.ts`, `data-upgrade-scenes-v7-errors.test.ts`
 * и `data-upgrade-scenes-v7-arc-errors.test.ts`. Успешные конвертации — в
 * `data-upgrade-scenes*.test.ts`.
 */

const harness = setupSceneMigrationHarness();
const { args, sceneFile, seedScene, chapterForDungeon } = harness;

const LOCATION_ID = LOCATED_SCENE_LOCATION_ID;

describe('версии и структура сцены', () => {
  it('v0/отрицательная версия — ошибка «ниже входной»', () => {
    seedScene({ ...makeSceneV1(), v: 0 }, PARTY_SCENE_ID);
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('ниже входной');
  });

  it('v11/v12 — ошибка «новее поддерживаемой 10», файл не перезаписывается', () => {
    for (const version of [11, 12]) {
      const file = seedScene(
        { ...makeSceneV10(), v: version },
        BASELINE_SCENE_ID,
      );
      const applied = expectSceneApplyRejected(
        harness,
        'новее поддерживаемой 10',
        `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
      );
      expect(readJsonFile(file).v).toBe(version);
      expect(applied.json.counts.applied).toBe(0);
    }
  });

  it('отсутствующая/нечисловая версия — ошибка', () => {
    const scene = makeSceneV1();
    delete scene.v;
    seedScene(scene, PARTY_SCENE_ID);
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('отсутствует или нечисловая');
  });

  it.each([
    ['v6', { ...makeSceneV6(), folder: 'Подземелье' }, 6],
    [
      'v7',
      {
        ...makeSceneV7({ locationId: undefined, portals: undefined }),
        folder: 'Подземелье',
      },
      7,
    ],
    [
      'v8',
      {
        ...makeSceneV8({ locationId: undefined, portals: undefined }),
        folder: 'Подземелье',
      },
      8,
    ],
    [
      'v9',
      {
        ...makeSceneV9({ locationId: undefined, portals: undefined }),
        folder: 'Подземелье',
      },
      9,
    ],
  ] as Array<[string, Record<string, unknown>, number]>)(
    '%s с лишним folder — ошибка fail-closed',
    (label, scene, version) => {
      const file = seedScene(scene, BASELINE_SCENE_ID);
      expectSceneApplyRejected(harness, `folder не поддерживается в ${label}`);
      expect(readJsonFile(file).v).toBe(version);
    },
  );

  const rectWithMatrix = (matrix: unknown = [1, 0, 0, 1, 1, 1]) => ({
    id: 'sp_0000000011',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 1,
    y: 1,
    w: 4,
    h: 4,
    matrix,
  });
  const labelWithMatrix = (matrix: unknown = [1, 0, 0, 1, 1, 1]) => ({
    id: 'sp_0000000012',
    kind: 'label',
    x: 2,
    y: 2,
    text: 'Метка',
    matrix,
  });

  it.each([
    ['v3: rect', 'v3', [rectWithMatrix()]],
    ['v4: rect', 'v4', [rectWithMatrix()]],
    ['v5: rect', 'v5', [rectWithMatrix()]],
    ['v6: rect', 'v6', [rectWithMatrix()]],
    ['v6: label', 'v6', [labelWithMatrix()]],
    ['v7: rect', 'v7', [rectWithMatrix()]],
    ['v7: label', 'v7', [labelWithMatrix()]],
  ] as Array<[string, string, Array<Record<string, unknown>>]>)(
    'matrix в %s — ошибка версии (поле v8 не проходит старый валидатор)',
    (_label, version, primitives) => {
      const make = {
        v3: makeSceneV3,
        v4: makeSceneV4,
        v5: makeSceneV5,
        v6: makeSceneV6,
        v7: makeSceneV7,
      }[version]!;
      expectSceneRefused(
        harness,
        { ...make({ locationId: undefined, portals: undefined }), primitives },
        'matrix не поддерживается',
      );
    },
  );

  it('v7: matrix на сцене, токене или портале — ошибка', () => {
    const base = makeSceneV7({ locationId: undefined, portals: undefined });
    expectSceneRefused(
      harness,
      { ...base, primitives: [], matrix: [1, 0, 0, 1, 0, 0] },
      'matrix не поддерживается',
    );
    const token = (base.tokens as Array<Record<string, unknown>>)[0];
    expectSceneRefused(
      harness,
      {
        ...base,
        primitives: [],
        tokens: [{ ...token, matrix: [1, 0, 0, 1, 0, 0] }],
      },
      'matrix не поддерживается',
    );
    expectSceneRefused(
      harness,
      makeSceneV7({
        primitives: [],
        portals: [{ ...scenePortal(), matrix: [1, 0, 0, 1, 0, 0] }],
      }),
      'matrix не поддерживается',
    );
  });

  const pathV6 = (
    points: Array<Record<string, unknown>>,
    overrides: Record<string, unknown> = {},
  ) => ({
    id: 'sp_0000000011',
    kind: 'path',
    role: 'decor',
    opacity: 1,
    points,
    closed: false,
    ...overrides,
  });
  const arcV7 = (overrides: Record<string, unknown> = {}) => ({
    id: 'sp_0000000012',
    kind: 'arc',
    role: 'wall',
    opacity: 1,
    cx: 12,
    cy: 8,
    rx: 4,
    ry: 3,
    start: 20,
    end: 200,
    closed: false,
    width: 0.5,
    ...overrides,
  });

  it.each([
    [
      'v6: path из одной точки',
      { ...makeSceneV6(), primitives: [pathV6([{ x: 1, y: 1 }])] },
      ['сцена v6 невалидна', 'points вне диапазона'],
    ],
    [
      'v6: v7-форма path с contours',
      {
        ...makeSceneV6(),
        primitives: [
          {
            ...pathV6([{ x: 1, y: 1 }]),
            contours: [],
            fillRule: 'evenodd',
          },
        ],
      },
      ['сцена v6 невалидна', 'contours не поддерживаются у path v6'],
    ],
    [
      'v6: arc',
      { ...makeSceneV6(), primitives: [arcV7()] },
      ['сцена v6 невалидна', 'kind геометрии не поддерживается'],
    ],
    [
      'v7: v6-форма path с points/closed',
      {
        ...makeSceneV6(),
        v: 7,
        primitives: [
          pathV6([
            { x: 1, y: 1 },
            { x: 3, y: 2 },
          ]),
        ],
      },
      ['сцена v7 невалидна', 'v7 path не поддерживает points/closed'],
    ],
    [
      'v7: arc с rx=0',
      { ...makeSceneV6(), v: 7, primitives: [arcV7({ rx: 0 })] },
      ['сцена v7 невалидна', 'arc.rx/ry должны быть > 0'],
    ],
    [
      'v7: path с fillRule=nonzero',
      {
        ...makeSceneV6(),
        v: 7,
        primitives: [
          {
            id: 'sp_0000000011',
            kind: 'path',
            role: 'decor',
            opacity: 1,
            fillRule: 'nonzero',
            contours: [
              {
                closed: false,
                start: { x: 1, y: 1 },
                segments: [{ type: 'L', x: 3, y: 2 }],
              },
            ],
          },
        ],
      },
      ['сцена v7 невалидна', "path.fillRule должен быть 'evenodd'"],
    ],
  ] as Array<[string, Record<string, unknown>, string[]]>)(
    'битая сцена (%s) — ошибка без записи и .bak',
    (_label, scene, expected) => {
      const applied = expectSceneRefused(harness, scene, expected[0]);
      for (const part of expected.slice(1)) {
        expect(applied.json.errors[0].message).toContain(part);
      }
    },
  );

  it('v4 с лишним folder — ошибка fail-closed, файл не трогается', () => {
    const file = seedScene(
      { ...makeSceneV4(), folder: 'Подземелье' },
      BASELINE_SCENE_ID,
    );
    expectSceneApplyRejected(
      harness,
      'folder не поддерживается в v4',
      `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
    );
    expect(readJsonFile(file).folder).toBe('Подземелье');
  });

  it('v4 с порталами — ошибка fail-closed: v4 их не знает', () => {
    const file = seedScene(
      { ...makeSceneV4({ locationId: LOCATION_ID }), portals: [scenePortal()] },
      BASELINE_SCENE_ID,
    );
    expectSceneApplyRejected(harness, 'portals не поддерживаются в v4');
    expect(readJsonFile(file).v).toBe(4);
    expect(readJsonFile(file).portals).toHaveLength(1);
  });

  it('v4 с chapterId и locationId одновременно или битым id — ошибка', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [
        {
          ...makeSceneV4(),
          chapterId: chapterForDungeon(),
          locationId: LOCATION_ID,
        },
        'взаимоисключающие',
      ],
      [{ ...makeSceneV4(), chapterId: 'bad' }, 'chapterId невалиден'],
      [{ ...makeSceneV4(), locationId: 'bad' }, 'locationId невалиден'],
    ];
    for (const [scene, expected] of cases) {
      const file = seedScene(scene, BASELINE_SCENE_ID);
      expectSceneApplyRejected(
        harness,
        expected,
        `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
      );
      expect(readJsonFile(file).v).toBe(4);
    }
  });

  it('v3 с родителем главы/локации — несогласованное состояние, файл не трогается', () => {
    const scene = { ...makeSceneV3(), chapterId: chapterForDungeon() };
    const file = seedScene(scene, BASELINE_SCENE_ID);
    expectSceneApplyRejected(harness, 'несогласованное состояние');
    expect(readJsonFile(file).v).toBe(3);
  });

  it('v3 с portals — несогласованное состояние, файл не трогается', () => {
    const file = seedScene(
      { ...makeSceneV3(), portals: [scenePortal()] },
      BASELINE_SCENE_ID,
    );
    expectSceneApplyRejected(harness, 'содержит portals');
    expect(readJsonFile(file).v).toBe(3);
  });

  it('структурно битая v2 (grid вне лимитов) не превращается в v5 и не пишется', () => {
    const scene = makeSceneV2({
      grid: { cols: 999, rows: 16, unit: 'ft', size: 5 },
    });
    const file = seedScene(scene, SECOND_SCENE_ID);
    expectSceneApplyRejected(harness, 'не проходит проверку v3');
    expect(readJsonFile(file).v).toBe(2);
  });

  it('структурно битая v3 — ошибка «сцена v3 невалидна», файл не пишется', () => {
    const scene = makeSceneV3({
      grid: { cols: 999, rows: 16, unit: 'ft', size: 5 },
    });
    const file = seedScene(scene, BASELINE_SCENE_ID);
    expectSceneApplyRejected(harness, 'сцена v3 невалидна');
    expect(readJsonFile(file).v).toBe(3);
  });

  it('невалидный JSON сцены — ошибка, файл не трогается', () => {
    const file = sceneFile(SECOND_SCENE_ID);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{oops');
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('валидным JSON');
    expect(fs.readFileSync(file, 'utf8')).toBe('{oops');
  });
});
