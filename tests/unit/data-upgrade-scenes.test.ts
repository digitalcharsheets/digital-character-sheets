import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import { parseSceneValue } from '@/lib/scene';

import {
  BASELINE_SCENE_ID,
  createUpgradeWorkspace,
  FIXED_CREATED,
  makePartyV2,
  makeSceneV1,
  makeSceneV2,
  makeSceneV3,
  PARTY_ID,
  PARTY_SCENE_ID,
  partyPath,
  readJsonFile,
  removeWorkspace,
  runUpgradeJson,
  scenePath,
  SECOND_SCENE_ID,
  snapshotTree,
  writeJsonFile,
  type UpgradeWorkspace,
} from '@tests/support/data-upgrade-fixtures';

/**
 * Сцены: v1 — замороженный migratePrimitiveV1 (floor/water/hazard → polygon,
 * wall/door → polyline, label → label), v2 → 3 только версия, v3 — no-op;
 * неизвестный v1-тип, версии ниже/выше и битая структура — ошибка без записи.
 */

let workspace: UpgradeWorkspace;

beforeEach(() => {
  workspace = createUpgradeWorkspace();
  // Валидный стол v2, чтобы обход видел только сцены.
  writeJsonFile(
    partyPath(workspace.dataDir, PARTY_ID),
    makePartyV2({ ownerUid: newUid(), invite: 'none', display: 'none' }),
  );
});

afterEach(() => {
  removeWorkspace(workspace.root);
});

const sceneFile = (id: string) => scenePath(workspace.dataDir, PARTY_ID, id);
const args = (mode: '--apply' | '--dry-run') => [
  mode,
  '--data-dir',
  workspace.dataDir,
];

function seedScene(scene: Record<string, unknown>, id: string): string {
  const file = sceneFile(id);
  writeJsonFile(file, scene);
  return file;
}

describe('сцена v1 → v3', () => {
  it('замороженный конвертер: polygon/polyline/label, rev+1, updatedAt, .bak', () => {
    const file = seedScene(makeSceneV1(), PARTY_SCENE_ID);
    const original = readJsonFile(file);

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const change = run.json.changes.find(
      (item: { kind: string }) => item.kind === 'scene',
    );
    expect(change).toMatchObject({
      kind: 'scene',
      path: `parties/${PARTY_ID}/scenes/${PARTY_SCENE_ID}.json`,
      fromVersion: 1,
      toVersion: 3,
      applied: true,
    });
    expect(change.details).toMatchObject({
      fromVersion: 1,
      primitivesConverted: 6,
      revFrom: 3,
      revTo: 4,
    });

    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(3);
    expect(stored.rev).toBe(4);
    expect(Date.parse(stored.updatedAt)).toBeGreaterThan(
      Date.parse(original.updatedAt as string),
    );
    expect(stored.createdAt).toBe(FIXED_CREATED);
    expect(stored.name).toBe('Сцена');
    expect(stored.visibleToPlayers).toBe(true);

    const primitives = stored.primitives as Array<Record<string, any>>;
    expect(
      primitives.map((primitive) => [
        primitive.id,
        primitive.kind,
        primitive.role ?? null,
      ]),
    ).toEqual([
      ['sp_0000000001', 'polygon', 'floor'],
      ['sp_0000000002', 'polyline', 'wall'],
      ['sp_0000000003', 'polyline', 'door'],
      ['sp_0000000004', 'polygon', 'water'],
      ['sp_0000000005', 'polygon', 'hazard'],
      ['sp_0000000006', 'label', null],
    ]);
    for (const shape of primitives.slice(0, 5)) {
      expect(shape.opacity).toBe(1);
      expect(shape.points.length).toBeGreaterThanOrEqual(2);
      expect(shape.type).toBeUndefined();
    }
    expect(primitives[0].label).toBe('Зал');
    expect(primitives[5]).toEqual({
      id: 'sp_0000000006',
      kind: 'label',
      x: 3,
      y: 3,
      text: 'Вход',
      opacity: 1,
    });
    expect(stored.tokens).toEqual(original.tokens);

    // Результат проходит текущий строгий парсер сцены v3.
    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(3);
    expect(parsed.primitives).toHaveLength(6);
    expect(parsed.tokens).toHaveLength(1);

    // .bak — исходная v1.
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });

  it('неизвестный тип v1 — ошибка, файл не изменяется и не пишется частично', () => {
    const scene = makeSceneV1({
      primitives: [
        {
          id: 'sp_0000000001',
          type: 'floor',
          points: [
            { x: 1, y: 1 },
            { x: 5, y: 1 },
            { x: 5, y: 5 },
          ],
        },
        {
          id: 'sp_0000000002',
          type: 'mystery',
          points: [
            { x: 1, y: 2 },
            { x: 2, y: 2 },
          ],
        },
      ],
    });
    const file = seedScene(scene, PARTY_SCENE_ID);
    const before = snapshotTree(workspace.root);

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(1);
    expect(dry.json.errors[0].message).toContain('примитив #2');
    expect(dry.json.errors[0].message).toContain('неизвестный тип');
    expect(dry.json.errors[0].path).toBe(
      `parties/${PARTY_ID}/scenes/${PARTY_SCENE_ID}.json`,
    );

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(1);
    expect(applied.json.backup).toBeNull();
    expect(applied.json.counts.applied).toBe(0);
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(readJsonFile(file).v).toBe(1);
  });
});

describe('сцена v2 → v3 и v3 no-op', () => {
  it('v2: меняются только v, rev и updatedAt; остальные поля и initiative сохраняются', () => {
    const file = seedScene(makeSceneV2(), SECOND_SCENE_ID);
    const original = readJsonFile<Record<string, any>>(file);

    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(0);
    const change = run.json.changes.find(
      (item: { kind: string }) => item.kind === 'scene',
    );
    expect(change.fromVersion).toBe(2);
    expect(change.details.primitivesConverted).toBe(0);
    expect(change.details).toMatchObject({ revFrom: 3, revTo: 4 });

    const stored = readJsonFile<Record<string, any>>(file);
    expect(stored.v).toBe(3);
    expect(stored.rev).toBe(4);
    expect(stored.updatedAt).not.toBe(original.updatedAt);
    expect(stored.folder).toBe('Подземелье');
    expect(stored.primitives).toEqual(original.primitives);
    expect(stored.tokens).toEqual(original.tokens);
    expect(stored.initiative).toEqual(original.initiative);
    expect(stored.background).toBe(original.background);
    expect(stored.grid).toEqual(original.grid);

    const parsed = parseSceneValue(stored, null, false);
    expect(parsed.v).toBe(3);
    expect(parsed.initiative).toEqual(original.initiative);
    expect(readJsonFile(`${file}.bak`)).toEqual(original);
  });

  it('v3 уже baseline — no-op: файл и .bak не создаются, отчёт помечает no-op', () => {
    const file = seedScene(makeSceneV3(), BASELINE_SCENE_ID);
    const before = snapshotTree(workspace.root);

    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(0);
    expect(run.json.changes).toEqual([]);
    expect(run.json.counts.scenes).toMatchObject({
      scanned: 1,
      changed: 0,
      unchanged: 1,
    });
    expect(run.json.noops).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'scene',
          path: `parties/${PARTY_ID}/scenes/${BASELINE_SCENE_ID}.json`,
          version: 3,
        }),
      ]),
    );
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.backup).toBeNull();
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(fs.existsSync(`${file}.bak`)).toBe(false);
  });
});

describe('версии и структура сцены', () => {
  it('v0/отрицательная версия — ошибка «ниже входной»', () => {
    seedScene({ ...makeSceneV1(), v: 0 }, PARTY_SCENE_ID);
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('ниже входной');
  });

  it('v4 — ошибка «новее поддерживаемой», файл не перезаписывается', () => {
    const file = seedScene({ ...makeSceneV3(), v: 4 }, BASELINE_SCENE_ID);
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('новее поддерживаемой');
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(readJsonFile(file).v).toBe(4);
  });

  it('отсутствующая/нечисловая версия — ошибка', () => {
    const scene = makeSceneV1();
    delete scene.v;
    seedScene(scene, PARTY_SCENE_ID);
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('отсутствует или нечисловая');
  });

  it('структурно битая v2 (grid вне лимитов) не превращается в v3 и не пишется', () => {
    const scene = makeSceneV2({
      grid: { cols: 999, rows: 16, unit: 'ft', size: 5 },
    });
    const file = seedScene(scene, SECOND_SCENE_ID);
    const before = snapshotTree(workspace.root);
    const run = runUpgradeJson(args('--apply'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('не проходит проверку v3');
    expect(snapshotTree(workspace.root)).toEqual(before);
    expect(readJsonFile(file).v).toBe(2);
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
