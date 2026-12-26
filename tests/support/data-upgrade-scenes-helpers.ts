/**
 * Общие хелперы сцен-тестов `data:upgrade`: портал, обёртки v6/v7-примитивов,
 * отказ apply, шапка мигрированной сцены и dry-run сцен в локации. Вынесено,
 * чтобы тесты не дублировали boilerplate и оставались в лимите 400 строк.
 */

import { expect } from 'vitest';

import {
  BASELINE_SCENE_ID,
  makeSceneV6,
  makeSceneV7,
  makeSceneV8,
  makeSceneV9,
  makeSceneV10,
  makeSceneV11,
  makeSceneV12,
  PARTY_ID,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
  type SnapshotEntry,
  type UpgradeJsonRun,
} from './data-upgrade-fixtures';
import {
  expectNoopApply,
  expectRejectedApply,
  expectSceneNoops,
  seedLocatedSceneParty,
  type UpgradeTestHarness,
} from './data-upgrade-harness';

/** Портал по умолчанию: в `SECOND_SCENE_ID`, точка (2,2), подпись «Выход». */
export function scenePortal(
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

/** Сцена v6-формы (вход) с заданными примитивами. */
export function sceneWithV6Primitives(
  primitives: Array<Record<string, unknown>>,
): Record<string, unknown> {
  return { ...makeSceneV6(), primitives };
}

/** Сцена v7-формы с заданными примитивами, без портала и локации. */
export function sceneWithV7Primitives(
  primitives: Array<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    ...makeSceneV7({ locationId: undefined, portals: undefined }),
    primitives,
  };
}

/** Сцена v8-формы (вход шага 8→10, с `matrix`) без портала и локации. */
export function sceneWithV8Primitives(
  primitives: Array<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    ...makeSceneV8({ locationId: undefined, portals: undefined }),
    primitives,
  };
}

/** Сцена v9-формы (вход шага 9→10, с `matrix` и `texture`) без портала и локации. */
export function sceneWithV9Primitives(
  primitives: Array<Record<string, unknown>>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...makeSceneV9({ locationId: undefined, portals: undefined, ...overrides }),
    primitives,
  };
}

/** Сцена v10-формы (с `matrix`, `texture` и группами токенов) без портала и локации. */
export function sceneWithV10Primitives(
  primitives: Array<Record<string, unknown>>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...makeSceneV10({
      locationId: undefined,
      portals: undefined,
      ...overrides,
    }),
    primitives,
  };
}

/** Сцена v11-формы (целевая, с `width` у всех фигур) без портала и локации. */
export function sceneWithV11Primitives(
  primitives: Array<Record<string, unknown>>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...makeSceneV11({
      locationId: undefined,
      portals: undefined,
      ...overrides,
    }),
    primitives,
  };
}

export function sceneWithV12Primitives(
  primitives: Array<Record<string, unknown>>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...makeSceneV12({
      locationId: undefined,
      portals: undefined,
      ...overrides,
    }),
    primitives,
  };
}

/** Apply отклонён (exit 1, без записи и `.bak`); проверить сообщение и путь. */
export function expectSceneApplyRejected(
  harness: Pick<UpgradeTestHarness, 'args' | 'workspace'>,
  expectedMessage: string,
  expectedPath?: string,
): UpgradeJsonRun {
  const before = snapshotTree(harness.workspace.root);
  const applied = expectRejectedApply(
    harness.args('--apply'),
    harness.workspace.root,
    before,
  );
  const error = applied.json.errors[0] as { path: string; message: string };
  expect(error.message).toContain(expectedMessage);
  if (expectedPath) expect(error.path).toBe(expectedPath);
  return applied;
}

/**
 * Сцена-фикстура не проходит проверку v6/v7: apply отклонён, сообщение
 * содержит `expected`, путь — файл сцены, версия файла не изменилась.
 */
export function expectSceneRefused(
  harness: Pick<UpgradeTestHarness, 'args' | 'seedScene' | 'workspace'>,
  scene: Record<string, unknown>,
  expected: string,
  sceneId: string = BASELINE_SCENE_ID,
): UpgradeJsonRun {
  const file = harness.seedScene(scene, sceneId);
  const before = snapshotTree(harness.workspace.root);
  const applied = expectRejectedApply(
    harness.args('--apply'),
    harness.workspace.root,
    before,
  );
  const error = applied.json.errors[0] as { path: string; message: string };
  expect(error.message).toContain(expected);
  expect(error.path).toBe(`parties/${PARTY_ID}/scenes/${sceneId}.json`);
  expect(readJsonFile(file).v).toBe(scene.v);
  return applied;
}

/**
 * Шапка мигрированной сцены: `v: 11`, `texture: 'off'` (старые данные
 * фактуры не знали; у v9–v10 текстура была своя и сохраняется), `rev+1`,
 * свежий `updatedAt`, прежний `createdAt`.
 */
export function expectSceneMigratedHeader(
  stored: Record<string, any>,
  original: Record<string, any>,
): void {
  expect(stored.v).toBe(12);
  expect(stored.texture).toBe(original.texture ?? 'off');
  expect(stored.rev).toBe(original.rev + 1);
  expect(Date.parse(stored.updatedAt)).toBeGreaterThan(
    Date.parse(original.updatedAt as string),
  );
  expect(stored.createdAt).toBe(original.createdAt);
}

/**
 * Пара сцен в локации: dry-run показывает `fromVersion → 11` с texture,
 * apply мигрирует обе, шапка/порталы/локация сохраняются. Возвращает
 * сохранённые записи для проверок порталов и родителя. Общий сценарий
 * 9→11 и 10→11, чтобы тесты не дублировали 40 строк (`dedupe:check`).
 */
export function expectLocatedPairUpgrade(
  harness: Pick<
    UpgradeTestHarness,
    'args' | 'workspace' | 'seedParty' | 'seedScene'
  >,
  makeScene: (overrides: Record<string, unknown>) => Record<string, unknown>,
  fromVersion: number,
): { source: Record<string, any>; target: Record<string, any> } {
  seedLocatedSceneParty(harness.seedParty);
  const sourceFile = harness.seedScene(
    makeScene({ id: PARTY_SCENE_ID, texture: 'soft' }),
    PARTY_SCENE_ID,
  );
  const targetFile = harness.seedScene(
    makeScene({
      id: SECOND_SCENE_ID,
      locationId: 'loc_0000000001',
      portals: undefined,
      texture: 'strong',
    }),
    SECOND_SCENE_ID,
  );
  const sourceBefore = readJsonFile<Record<string, any>>(sourceFile);
  const targetBefore = readJsonFile<Record<string, any>>(targetFile);
  const before = snapshotTree(harness.workspace.root);
  const dry = runUpgradeJson(harness.args('--dry-run'));
  expect(dry.status).toBe(2);
  expect(dry.json.errors).toEqual([]);
  expect(
    (dry.json.changes as Array<Record<string, any>>).map((change) => [
      change.kind,
      change.fromVersion,
      change.toVersion,
      change.details.texture,
    ]),
  ).toEqual([
    ['scene', fromVersion, 12, 'soft'],
    ['scene', fromVersion, 12, 'strong'],
  ]);
  expect(snapshotTree(harness.workspace.root)).toEqual(before);

  const applied = runUpgradeJson(harness.args('--apply'));
  expect([applied.status, applied.json.errors]).toEqual([0, []]);
  const source = readJsonFile<Record<string, any>>(sourceFile);
  const target = readJsonFile<Record<string, any>>(targetFile);
  expectSceneMigratedHeader(source, sourceBefore);
  expectSceneMigratedHeader(target, targetBefore);
  return { source, target };
}

/**
 * Dry-run миграции сцен в локации: exit 2, без ошибок, ровно `expected.length`
 * изменений сцен в порядке id (`fromVersion → toVersion`), снимок не изменён.
 */
export function expectLocatedScenesDryRun(
  harness: Pick<UpgradeTestHarness, 'args' | 'workspace'>,
  expected: ReadonlyArray<{ sceneId: string; fromVersion: number }>,
  toVersion = 12,
): { dry: UpgradeJsonRun; before: SnapshotEntry[] } {
  const before = snapshotTree(harness.workspace.root);
  const dry = runUpgradeJson(harness.args('--dry-run'));
  expect(dry.status).toBe(2);
  expect(dry.json.errors).toEqual([]);
  const changes = dry.json.changes as Array<Record<string, any>>;
  expect(changes).toHaveLength(expected.length);
  for (const [index, change] of changes.entries()) {
    expect(change).toMatchObject({
      kind: 'scene',
      path: `parties/${PARTY_ID}/scenes/${expected[index].sceneId}.json`,
      fromVersion: expected[index].fromVersion,
      toVersion,
    });
  }
  expect(snapshotTree(harness.workspace.root)).toEqual(before);
  return { dry, before };
}

/**
 * Apply миграции сцен в локации: exit 0, без ошибок, все `scenes` сцен
 * изменились и посчитаны в `scenesMigrated`; стол при этом не менялся.
 */
export function expectLocatedScenesApplied(
  harness: Pick<UpgradeTestHarness, 'args'>,
  scenes: number,
): UpgradeJsonRun {
  const applied = runUpgradeJson(harness.args('--apply'));
  expect(applied.status).toBe(0);
  expect(applied.json.errors).toEqual([]);
  expect(applied.json.counts).toMatchObject({
    parties: { scanned: 1, changed: 0, unchanged: 1 },
    scenes: { scanned: scenes, changed: scenes, unchanged: 0 },
    scenesMigrated: scenes,
  });
  return applied;
}

/** rect-примитив с `matrix` для data-upgrade-тестов v8/v9 (id `sp_0000000011`). */
export function sceneRectWith(
  matrix: unknown,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'sp_0000000011',
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 1,
    y: 1,
    w: 4,
    h: 4,
    matrix,
    ...overrides,
  };
}

/** Сцена v8-формы с примитивами и без родителя/порталов (для отказов 8→9). */
export function sceneWithV8Matrix(
  primitives: Array<Record<string, unknown>>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { ...sceneWithV8Primitives(primitives), ...overrides };
}

// Все матрицы подобраны так, что мировой образ лежит в холсте 24×16:
// rect 1..5 × 1..5, исключение — метка в (0, 0) с σ1 = 100 (якорь в холсте).
export const ALL_KINDS_WITH_MATRIX: Array<Record<string, unknown>> = [
  sceneRectWith([0, 1, -1, 0, 15, 1], { id: 'sp_0000000011' }),
  sceneRectWith([1, 0, 0, 1, 0, 0], { id: 'sp_0000000012' }),
  sceneRectWith([6e-17, 1, -1, 6e-17, 15, 1], { id: 'sp_0000000013' }),
  sceneRectWith([0.01, 0, 0, 1, 0, 0], { id: 'sp_0000000014' }),
  sceneRectWith([2, 0, 0, 0.5, 0, 2], { id: 'sp_0000000015' }),
  sceneRectWith([0, 1, 1, 0, 0, 0], { id: 'sp_0000000016' }),
  sceneRectWith([1.0000004, 0, 0, 1, 0, 0], { id: 'sp_0000000017' }),
  sceneRectWith([1, 0, 0, 1, 2, 2], { id: 'sp_0000000018' }),
  {
    id: 'sp_0000000019',
    kind: 'ellipse',
    role: 'water',
    opacity: 0.75,
    cx: 10,
    cy: 8,
    rx: 2,
    ry: 1,
    matrix: [1.5, 0, 0, 0.75, 2, -1],
  },
  {
    id: 'sp_0000000020',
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
    matrix: [-1, 0, 0, 1, 20, 0],
  },
  {
    id: 'sp_0000000021',
    kind: 'path',
    role: 'decor',
    opacity: 1,
    fillRule: 'evenodd',
    width: 0.4,
    matrix: [1, 0.5, 0, 1, 0, 0],
    contours: [
      {
        closed: false,
        start: { x: 1, y: 1 },
        segments: [{ type: 'L', x: 3, y: 2 }],
      },
    ],
  },
  {
    id: 'sp_0000000022',
    kind: 'polygon',
    role: 'hazard',
    opacity: 1,
    points: [
      { x: 2, y: 2 },
      { x: 6, y: 2 },
      { x: 4, y: 5 },
    ],
    matrix: [1, 0, 0, 1, 3, 2],
  },
  {
    id: 'sp_0000000023',
    kind: 'polyline',
    role: 'wall',
    opacity: 1,
    points: [
      { x: 1, y: 6 },
      { x: 6, y: 6 },
    ],
    matrix: [2, 0, 0, 1, 1, 1],
  },
  {
    id: 'sp_0000000024',
    kind: 'label',
    opacity: 1,
    x: 4,
    y: 4,
    text: 'Метка',
    matrix: [0, 1, -1, 0, 8, 8],
  },
  {
    id: 'sp_0000000025',
    kind: 'label',
    opacity: 1,
    x: 0,
    y: 0,
    text: 'Предел',
    matrix: [100, 0, 0, 1, 0, 0],
  },
];

/**
 * Общие отказные кейсы `matrix` для входа v9/v10: битая матрица, σ1 > 100 и
 * `matrix` на самой сцене. Ожидаемое сообщение — подстрока ошибки валидатора.
 */
export const BAD_MATRIX_CASES: Array<[string, unknown, string]> = [
  ['битая matrix', [0, 0, 0, 0, 0, 0], 'вырождена'],
  ['σ1 > 100', [101, 0, 0, 1, 0, 0], 'вне диапазона масштаба'],
  ['matrix на сцене', null, 'matrix допустима только у примитивов'],
];

/**
 * Dry-run миграции пары сцен: exit 2, без ошибок, ровно два изменения и
 * неизменённый снимок. Возвращает отчёт и снимок `before` для сверки.
 */
export function expectPairScenesDryRun(
  harness: Pick<UpgradeTestHarness, 'args' | 'workspace'>,
): { dry: UpgradeJsonRun; before: SnapshotEntry[] } {
  const before = snapshotTree(harness.workspace.root);
  const dry = runUpgradeJson(harness.args('--dry-run'));
  expect(dry.status).toBe(2);
  expect(dry.json.errors).toEqual([]);
  expect(dry.json.changes).toHaveLength(2);
  return { dry, before };
}

/**
 * Apply миграции одной сцены: exit 0 без ошибок, сцена стала v10 с
 * `texture: 'off'` (или прежней текстурой v9), `rev+1` и свежим `updatedAt`.
 * Возвращает исходник и сохранённую запись для проверок геометрии и `.bak`.
 */
export function applySceneUpgrade(
  harness: Pick<UpgradeTestHarness, 'args'>,
  file: string,
): { original: Record<string, any>; stored: Record<string, any> } {
  const original = readJsonFile<Record<string, any>>(file);
  const applied = runUpgradeJson(harness.args('--apply'));
  expect(applied.status).toBe(0);
  expect(applied.json.errors).toEqual([]);
  const stored = readJsonFile<Record<string, any>>(file);
  expectSceneMigratedHeader(stored, original);
  return { original, stored };
}

/**
 * Повторный запуск после apply: no-op без записи и новых `.bak`, а dry-run не
 * находит изменений и перечисляет сцены среди noop-записей.
 */
export function expectIdempotentScenesApply(
  harness: Pick<UpgradeTestHarness, 'args' | 'workspace'>,
  sceneIds: readonly string[] = [PARTY_SCENE_ID, SECOND_SCENE_ID],
): void {
  const afterApply = snapshotTree(harness.workspace.root);
  expectNoopApply(harness.args('--apply'), harness.workspace.root, afterApply);
  const again = runUpgradeJson(harness.args('--dry-run'));
  expect(again.status).toBe(0);
  expect(again.json.changes).toEqual([]);
  expectSceneNoops(again.json.noops, sceneIds);
}
