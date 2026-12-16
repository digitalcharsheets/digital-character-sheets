import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  BASELINE_SCENE_ID,
  makeSceneV1,
  makeSceneV2,
  makeSceneV3,
  makeSceneV4,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
  snapshotTree,
} from '@tests/support/data-upgrade-fixtures';
import {
  expectRejectedApply,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Сцены: ошибки версий (ниже/выше/без версии), `folder` в v4, невалидные
 * родители, родитель в v3, битая структура v2/v3 и нечитаемый JSON — ошибка
 * без записи и без частичных изменений. Успешные конвертации — в
 * `data-upgrade-scenes.test.ts`.
 */

const { workspace, args, sceneFile, seedScene, chapterForDungeon } =
  setupSceneMigrationHarness();

describe('версии и структура сцены', () => {
  it('v0/отрицательная версия — ошибка «ниже входной»', () => {
    seedScene({ ...makeSceneV1(), v: 0 }, PARTY_SCENE_ID);
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('ниже входной');
  });

  it('v5 — ошибка «новее поддерживаемой», файл не перезаписывается', () => {
    const file = seedScene({ ...makeSceneV4(), v: 5 }, BASELINE_SCENE_ID);
    const before = snapshotTree(workspace.root);
    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.errors[0].message).toContain('новее поддерживаемой');
    expect(readJsonFile(file).v).toBe(5);
  });

  it('отсутствующая/нечисловая версия — ошибка', () => {
    const scene = makeSceneV1();
    delete scene.v;
    seedScene(scene, PARTY_SCENE_ID);
    const run = runUpgradeJson(args('--dry-run'));
    expect(run.status).toBe(1);
    expect(run.json.errors[0].message).toContain('отсутствует или нечисловая');
  });

  it('v4 с лишним folder — ошибка fail-closed, файл не трогается', () => {
    const file = seedScene(
      { ...makeSceneV4(), folder: 'Подземелье' },
      BASELINE_SCENE_ID,
    );
    const before = snapshotTree(workspace.root);
    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.errors[0].message).toContain('сцена v4 невалидна');
    expect(applied.json.errors[0].message).toContain(
      'folder не поддерживается в v4',
    );
    expect(readJsonFile(file).folder).toBe('Подземелье');
  });

  it('v4 с chapterId и locationId одновременно или битым id — ошибка', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [
        {
          ...makeSceneV4(),
          chapterId: chapterForDungeon(),
          locationId: 'loc_0000000001',
        },
        'взаимоисключающие',
      ],
      [{ ...makeSceneV4(), chapterId: 'bad' }, 'chapterId невалиден'],
      [{ ...makeSceneV4(), locationId: 'bad' }, 'locationId невалиден'],
    ];
    for (const [scene, expected] of cases) {
      const file = seedScene(scene, BASELINE_SCENE_ID);
      const before = snapshotTree(workspace.root);
      const applied = expectRejectedApply(
        args('--apply'),
        workspace.root,
        before,
      );
      expect(applied.json.errors[0].message).toContain('сцена v4 невалидна');
      expect(applied.json.errors[0].message).toContain(expected);
      expect(readJsonFile(file).v).toBe(4);
    }
  });

  it('v3 с родителем главы/локации — несогласованное состояние, файл не трогается', () => {
    const scene = { ...makeSceneV3(), chapterId: chapterForDungeon() };
    const file = seedScene(scene, BASELINE_SCENE_ID);
    const before = snapshotTree(workspace.root);
    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.errors[0].message).toContain(
      'несогласованное состояние',
    );
    expect(readJsonFile(file).v).toBe(3);
  });

  it('структурно битая v2 (grid вне лимитов) не превращается в v4 и не пишется', () => {
    const scene = makeSceneV2({
      grid: { cols: 999, rows: 16, unit: 'ft', size: 5 },
    });
    const file = seedScene(scene, SECOND_SCENE_ID);
    const before = snapshotTree(workspace.root);
    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.errors[0].message).toContain('не проходит проверку v3');
    expect(readJsonFile(file).v).toBe(2);
  });

  it('структурно битая v3 — ошибка «сцена v3 невалидна», файл не пишется', () => {
    const scene = makeSceneV3({
      grid: { cols: 999, rows: 16, unit: 'ft', size: 5 },
    });
    const file = seedScene(scene, BASELINE_SCENE_ID);
    const before = snapshotTree(workspace.root);
    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.errors[0].message).toContain('сцена v3 невалидна');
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
