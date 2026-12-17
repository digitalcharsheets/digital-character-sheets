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
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectRejectedApply,
  LOCATED_SCENE_LOCATION_ID,
  seedLocatedSceneParty,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Сцены: ошибки версий (ниже/выше/без версии), `folder` в v4/v5/v6, порталы в
 * v4 и невалидные порталы v5/v6 (форма, координаты, подпись, цель, локация,
 * кросс-файловая целостность), невалидные родители, родитель в v3, битая
 * структура v2/v3 и нечитаемый JSON — ошибка без записи и без частичных
 * изменений. Успешные конвертации — в `data-upgrade-scenes.test.ts` и
 * `data-upgrade-scenes-v5.test.ts`; `path`/`groupId` schema v6 — в
 * `data-upgrade-scenes-v6.test.ts`.
 */

const { workspace, args, sceneFile, seedParty, seedScene, chapterForDungeon } =
  setupSceneMigrationHarness();

const LOCATION_ID = LOCATED_SCENE_LOCATION_ID;

function portal(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'po_0000000001',
    targetSceneId: SECOND_SCENE_ID,
    x: 2,
    y: 2,
    label: 'Выход',
    ...overrides,
  };
}

/** Проверить, что apply отклонён без записи, и вернуть отчёт. */
function rejectedApply(expectedMessage: string, expectedPath?: string) {
  const before = snapshotTree(workspace.root);
  const applied = expectRejectedApply(args('--apply'), workspace.root, before);
  const error = applied.json.errors[0] as { path: string; message: string };
  expect(error.message).toContain(expectedMessage);
  if (expectedPath) expect(error.path).toBe(expectedPath);
  return { applied, before, error };
}

describe('версии и структура сцены', () => {
  it('v0/отрицательная версия — ошибка «ниже входной»', () => {
    seedScene({ ...makeSceneV1(), v: 0 }, PARTY_SCENE_ID);
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('ниже входной');
  });

  it('v7 — ошибка «новее поддерживаемой», файл не перезаписывается', () => {
    const file = seedScene({ ...makeSceneV5(), v: 7 }, BASELINE_SCENE_ID);
    const { applied } = rejectedApply(
      'новее поддерживаемой',
      `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
    );
    expect(readJsonFile(file).v).toBe(7);
    expect(applied.json.counts.applied).toBe(0);
  });

  it('отсутствующая/нечисловая версия — ошибка', () => {
    const scene = makeSceneV1();
    delete scene.v;
    seedScene(scene, PARTY_SCENE_ID);
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('отсутствует или нечисловая');
  });

  it('v6 с лишним folder — ошибка fail-closed', () => {
    const file = seedScene(
      { ...makeSceneV5(), v: 6, folder: 'Подземелье' },
      BASELINE_SCENE_ID,
    );
    rejectedApply('folder не поддерживается в v6');
    expect(readJsonFile(file).v).toBe(6);
  });

  it('v4 с лишним folder — ошибка fail-closed, файл не трогается', () => {
    const file = seedScene(
      { ...makeSceneV4(), folder: 'Подземелье' },
      BASELINE_SCENE_ID,
    );
    rejectedApply(
      'folder не поддерживается в v4',
      `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
    );
    expect(readJsonFile(file).folder).toBe('Подземелье');
  });

  it('v4 с порталами — ошибка fail-closed: v4 их не знает', () => {
    const file = seedScene(
      { ...makeSceneV4({ locationId: LOCATION_ID }), portals: [portal()] },
      BASELINE_SCENE_ID,
    );
    rejectedApply('portals не поддерживаются в v4');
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
      rejectedApply(
        expected,
        `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
      );
      expect(readJsonFile(file).v).toBe(4);
    }
  });

  it('v3 с родителем главы/локации — несогласованное состояние, файл не трогается', () => {
    const scene = { ...makeSceneV3(), chapterId: chapterForDungeon() };
    const file = seedScene(scene, BASELINE_SCENE_ID);
    rejectedApply('несогласованное состояние');
    expect(readJsonFile(file).v).toBe(3);
  });

  it('v3 с portals — несогласованное состояние, файл не трогается', () => {
    const file = seedScene(
      { ...makeSceneV3(), portals: [portal()] },
      BASELINE_SCENE_ID,
    );
    rejectedApply('содержит portals');
    expect(readJsonFile(file).v).toBe(3);
  });

  it('структурно битая v2 (grid вне лимитов) не превращается в v5 и не пишется', () => {
    const scene = makeSceneV2({
      grid: { cols: 999, rows: 16, unit: 'ft', size: 5 },
    });
    const file = seedScene(scene, SECOND_SCENE_ID);
    rejectedApply('не проходит проверку v3');
    expect(readJsonFile(file).v).toBe(2);
  });

  it('структурно битая v3 — ошибка «сцена v3 невалидна», файл не пишется', () => {
    const scene = makeSceneV3({
      grid: { cols: 999, rows: 16, unit: 'ft', size: 5 },
    });
    const file = seedScene(scene, BASELINE_SCENE_ID);
    rejectedApply('сцена v3 невалидна');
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

describe('сцена v5: локальные инварианты порталов', () => {
  it('v5 с лишним folder — ошибка fail-closed', () => {
    const file = seedScene(
      { ...makeSceneV5(), folder: 'Подземелье' },
      BASELINE_SCENE_ID,
    );
    rejectedApply(
      'folder не поддерживается в v5',
      `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
    );
    expect(readJsonFile(file).folder).toBe('Подземелье');
  });

  it('порталы у сцены без locationId — ошибка', () => {
    seedScene(
      makeSceneV5({ id: BASELINE_SCENE_ID, portals: [portal()] }),
      BASELINE_SCENE_ID,
    );
    rejectedApply('portals допустимы только у сцены с locationId');
  });

  const invalidPortals: Array<{
    name: string;
    portals: unknown;
    expected: string;
  }> = [
    { name: 'не массив', portals: 'oops', expected: 'portals не массив' },
    {
      name: 'больше лимита 20',
      portals: Array.from({ length: 21 }, (_, index) =>
        portal({ id: `po_${String(index + 1).padStart(10, '0')}` }),
      ),
      expected: 'portals больше лимита 20',
    },
    {
      name: 'битый id',
      portals: [portal({ id: 'po_bad' })],
      expected: 'portals[0].id невалиден',
    },
    {
      name: 'дублирующийся id',
      portals: [portal(), portal({ targetSceneId: PARTY_SCENE_ID })],
      expected: 'дублирующийся id портала',
    },
    {
      name: 'битая цель',
      portals: [portal({ targetSceneId: 'bad' })],
      expected: 'portals[0].targetSceneId невалиден',
    },
    {
      name: 'цель — сама сцена',
      portals: [portal({ targetSceneId: BASELINE_SCENE_ID })],
      expected: 'портал ведёт в саму сцену',
    },
    {
      name: 'x вне сетки',
      portals: [portal({ x: 25 })],
      expected: 'portals[0].x вне сетки',
    },
    {
      name: 'x не по шагу 0.5',
      portals: [portal({ x: 1.3 })],
      expected: 'portals[0].x вне сетки',
    },
    {
      name: 'y отрицательный',
      portals: [portal({ y: -1 })],
      expected: 'portals[0].y вне сетки',
    },
    {
      name: 'пустая подпись',
      portals: [portal({ label: '   ' })],
      expected: 'portals[0].label пуст',
    },
    {
      name: 'подпись длиннее 80',
      portals: [portal({ label: 'x'.repeat(81) })],
      expected: 'portals[0].label пуст или длиннее лимита',
    },
    {
      name: 'подпись не строка',
      portals: [portal({ label: 42 })],
      expected: 'portals[0].label не строка',
    },
  ];

  it.each(invalidPortals)(
    'невалидный портал ($name) — ошибка, файл не меняется',
    ({ portals, expected }) => {
      const file = seedScene(
        makeSceneV5({
          id: BASELINE_SCENE_ID,
          locationId: LOCATION_ID,
          portals,
        }),
        BASELINE_SCENE_ID,
      );
      const before = snapshotTree(workspace.root);
      const applied = expectRejectedApply(
        args('--apply'),
        workspace.root,
        before,
      );
      expect(applied.json.errors[0].message).toContain('сцена v5 невалидна');
      expect(applied.json.errors[0].message).toContain(expected);
      expect(readJsonFile(file).v).toBe(5);
    },
  );
});

describe('сцена v5: кросс-файловая проверка порталов', () => {
  it('цель не существует среди сцен стола — ошибка', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [portal({ targetSceneId: 'sc_0000000009' })],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
      SECOND_SCENE_ID,
    );
    rejectedApply('не найдена среди сцен стола');
  });

  it('цель в другой локации — ошибка', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [portal()],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: 'loc_0000000002' }),
      SECOND_SCENE_ID,
    );
    rejectedApply('не в той же локации');
  });

  it('цель без локации (сцена в главе) — ошибка «не в той же локации»', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [portal()],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, chapterId: chapterForDungeon() }),
      SECOND_SCENE_ID,
    );
    rejectedApply('не в той же локации');
  });

  it('локация источника не найдена в party.json v3 — ошибка', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: 'loc_0000000009',
        portals: [portal()],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: 'loc_0000000009' }),
      SECOND_SCENE_ID,
    );
    rejectedApply('локация сцены с порталами не найдена');
  });
});
