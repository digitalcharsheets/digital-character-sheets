import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  chapterIdForFolder,
  FIXED_CREATED,
  makeChapter,
  makePartyV1,
  makePartyV3,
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
  expectNoopApply,
  expectNoopDryRun,
  expectRejectedApply,
  expectSceneMigrationDryRun,
  setupUpgradeHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Частичный сбой и повтор: стол пишется раньше сцен, поэтому при обрыве
 * повтор видит party v3 и добирает сцены по именам существующих глав, не
 * создавая дублей; id/active/order и `.bak` сохраняются. Целевой стол v3 с
 * локацией и сценой v5 — no-op; сцена v4 в такой локации мигрирует шагом
 * 4→5 (родитель и локация сохраняются); локации + сцены v1–v3 — fail-closed.
 */

const { workspace, args, partyFile, sceneFile, seedParty, seedScene } =
  setupUpgradeHarness();

/** Целевой стол v3 с главой и локацией; сцена `scene` кладётся в неё. */
function seedLocationParty(scene: Record<string, unknown>): void {
  const chapter = makeChapter('Глава', 0);
  const location = {
    id: 'loc_0000000001',
    chapterId: chapter.id,
    name: 'Зал',
    order: 0,
    grid: { unit: 'ft', size: 5 },
    background: 'stone-dark',
    scenes: [{ sceneId: SECOND_SCENE_ID, x: 0, y: 0 }],
    createdAt: FIXED_CREATED,
    updatedAt: FIXED_CREATED,
  };
  seedParty(
    makePartyV3({
      ownerUid: newUid(),
      chapters: [chapter],
      locations: [location],
      sceneOrder: [SECOND_SCENE_ID],
      activeSceneId: SECOND_SCENE_ID,
    }),
  );
  seedScene(scene, SECOND_SCENE_ID);
}

describe('частичный сбой и повтор', () => {
  it('party v3 + сцена v3: глава ищется по имени, её id сохраняется, стол не переписывается', () => {
    seedParty(
      makePartyV3({
        ownerUid: newUid(),
        chapters: [makeChapter('Подземелье', 0, { id: 'ch_0000000001' })],
        sceneOrder: [SECOND_SCENE_ID],
        activeSceneId: SECOND_SCENE_ID,
        rev: 8,
      }),
    );
    const partyBefore = fs.readFileSync(partyFile(), 'utf8');
    seedScene(
      makeSceneV3({ id: SECOND_SCENE_ID, folder: 'Подземелье' }),
      SECOND_SCENE_ID,
    );
    const originalScene = readJsonFile<Record<string, any>>(
      sceneFile(SECOND_SCENE_ID),
    );

    const dry = expectSceneMigrationDryRun(
      args('--dry-run'),
      workspace.root,
      SECOND_SCENE_ID,
      3,
    );
    // id существующей главы, а не пересчитанный детерминированный.
    expect(dry.json.changes[0].details.chapterId).toBe('ch_0000000001');
    expect(fs.readFileSync(partyFile(), 'utf8')).toBe(partyBefore);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.changes).toHaveLength(1);
    expect(applied.json.counts).toMatchObject({
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 1, changed: 1, unchanged: 0 },
      chaptersCreated: 0,
      scenesMigrated: 1,
    });
    expect(fs.readFileSync(partyFile(), 'utf8')).toBe(partyBefore);
    expect(fs.existsSync(`${partyFile()}.bak`)).toBe(false);

    const scene = readJsonFile<Record<string, any>>(sceneFile(SECOND_SCENE_ID));
    expect(scene.v).toBe(5);
    expect(scene.rev).toBe(originalScene.rev + 1);
    expect(scene.folder).toBeUndefined();
    expect(scene.chapterId).toBe('ch_0000000001');
    expect(readJsonFile(`${sceneFile(SECOND_SCENE_ID)}.bak`)).toEqual(
      originalScene,
    );

    const again = runUpgradeJson(args('--apply'));
    expect(again.status).toBe(0);
    expect(again.json.changes).toEqual([]);
  });

  it('сбой записи сцены после party.json: повтор добирает сцены по существующим главам', () => {
    seedParty(
      makePartyV1({
        ownerUid: newUid(),
        sceneOrder: [PARTY_SCENE_ID, SECOND_SCENE_ID],
      }),
    );
    const originalParty = readJsonFile<Record<string, any>>(partyFile());
    seedScene(
      makeSceneV2({ id: PARTY_SCENE_ID, folder: 'Глава A' }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV2({ id: SECOND_SCENE_ID, folder: 'Глава B' }),
      SECOND_SCENE_ID,
    );
    const originalFirst = readJsonFile<Record<string, any>>(
      sceneFile(PARTY_SCENE_ID),
    );
    const originalSecond = readJsonFile<Record<string, any>>(
      sceneFile(SECOND_SCENE_ID),
    );

    // Каталог на месте .bak второй сцены: party и первая сцена запишутся,
    // вторая упадёт, и apply остановится.
    fs.mkdirSync(`${sceneFile(SECOND_SCENE_ID)}.bak`, { recursive: true });
    const failed = runUpgradeJson(args('--apply'));
    expect(failed.status).toBe(1);
    expect(failed.json.ok).toBe(false);
    expect(
      (failed.json.changes as Array<Record<string, unknown>>).map((change) => [
        change.kind,
        change.status,
      ]),
    ).toEqual([
      ['party', 'applied'],
      ['scene', 'applied'],
      ['scene', 'failed'],
    ]);

    // party.json уже v3 с обеими главами; .bak — исходный v1.
    const partyAfterFailure = readJsonFile<Record<string, any>>(partyFile());
    expect(partyAfterFailure.v).toBe(3);
    expect(partyAfterFailure.chapters.map((ch: any) => ch.name)).toEqual([
      'Глава A',
      'Глава B',
    ]);
    expect(partyAfterFailure.chapters.map((ch: any) => ch.id)).toEqual([
      chapterIdForFolder(PARTY_ID, 'Глава A'),
      chapterIdForFolder(PARTY_ID, 'Глава B'),
    ]);
    expect(readJsonFile(`${partyFile()}.bak`)).toEqual(originalParty);
    expect(readJsonFile<Record<string, any>>(sceneFile(PARTY_SCENE_ID)).v).toBe(
      5,
    );
    expect(
      readJsonFile<Record<string, any>>(sceneFile(PARTY_SCENE_ID)).chapterId,
    ).toBe(chapterIdForFolder(PARTY_ID, 'Глава A'));
    expect(
      readJsonFile<Record<string, any>>(sceneFile(SECOND_SCENE_ID)).v,
    ).toBe(2);

    // Убираем инъекцию и повторяем: стол уже v3, сцена добирается по главе.
    fs.rmSync(`${sceneFile(SECOND_SCENE_ID)}.bak`, {
      recursive: true,
      force: true,
    });
    const partyBeforeRetry = fs.readFileSync(partyFile(), 'utf8');
    const dry = expectSceneMigrationDryRun(
      args('--dry-run'),
      workspace.root,
      SECOND_SCENE_ID,
      2,
    );
    expect(dry.json.changes[0].details.chapterId).toBe(
      chapterIdForFolder(PARTY_ID, 'Глава B'),
    );

    const resumed = runUpgradeJson(args('--apply'));
    expect(resumed.status).toBe(0);
    expect(resumed.json.changes).toHaveLength(1);
    expect(fs.readFileSync(partyFile(), 'utf8')).toBe(partyBeforeRetry);
    // .bak стола остался исходным v1: стол при повторе не переписывался.
    expect(readJsonFile(`${partyFile()}.bak`)).toEqual(originalParty);

    const secondScene = readJsonFile<Record<string, any>>(
      sceneFile(SECOND_SCENE_ID),
    );
    expect(secondScene.v).toBe(5);
    expect(secondScene.rev).toBe(originalSecond.rev + 1);
    expect(secondScene.folder).toBeUndefined();
    expect(secondScene.chapterId).toBe(chapterIdForFolder(PARTY_ID, 'Глава B'));
    expect(readJsonFile(`${sceneFile(SECOND_SCENE_ID)}.bak`)).toEqual(
      originalSecond,
    );
    expect(readJsonFile(`${sceneFile(PARTY_SCENE_ID)}.bak`)).toEqual(
      originalFirst,
    );

    const final = runUpgradeJson(args('--apply'));
    expect(final.status).toBe(0);
    expect(final.json.changes).toEqual([]);
  });
});

describe('целевой стол v3 с локациями (совместимость)', () => {
  it('party v3 с валидной локацией и сцена v5 — no-op, без записи', () => {
    seedLocationParty(
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: 'loc_0000000001' }),
    );
    const before = snapshotTree(workspace.root);

    expectNoopDryRun(args('--dry-run'), workspace.root, before, {
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 1, changed: 0, unchanged: 1 },
    });
    expectNoopApply(args('--apply'), workspace.root, before);
  });

  it('party v3 с локацией и сцена v4 — мигрирует 4→5, локация и rev сохраняются', () => {
    seedLocationParty(
      makeSceneV4({ id: SECOND_SCENE_ID, locationId: 'loc_0000000001' }),
    );
    const original = readJsonFile<Record<string, any>>(
      sceneFile(SECOND_SCENE_ID),
    );
    const partyBefore = fs.readFileSync(partyFile(), 'utf8');

    const dry = expectSceneMigrationDryRun(
      args('--dry-run'),
      workspace.root,
      SECOND_SCENE_ID,
      4,
    );
    expect(dry.json.changes[0].details).toMatchObject({
      folderConverted: false,
      primitivesConverted: 0,
      revFrom: original.rev,
      revTo: original.rev + 1,
    });
    expect(dry.json.changes[0].details.chapterId).toBeUndefined();

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.counts).toMatchObject({
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 1, changed: 1, unchanged: 0 },
    });
    expect(fs.readFileSync(partyFile(), 'utf8')).toBe(partyBefore);
    const scene = readJsonFile<Record<string, any>>(sceneFile(SECOND_SCENE_ID));
    expect(scene.v).toBe(5);
    expect(scene.rev).toBe(original.rev + 1);
    expect(scene.locationId).toBe('loc_0000000001');
    expect(scene.chapterId).toBeUndefined();
    expect(scene.portals).toBeUndefined();
    expect(readJsonFile(`${sceneFile(SECOND_SCENE_ID)}.bak`)).toEqual(original);

    const again = runUpgradeJson(args('--apply'));
    expect(again.status).toBe(0);
    expect(again.json.changes).toEqual([]);
  });

  it('party v3 с локацией и сценой v3 — несогласованное состояние, без записи', () => {
    seedLocationParty(
      makeSceneV3({ id: SECOND_SCENE_ID, folder: 'Подземелье' }),
    );
    const before = snapshotTree(workspace.root);

    const applied = expectRejectedApply(
      args('--apply'),
      workspace.root,
      before,
    );
    expect(applied.json.changes).toEqual([]);
    expect(applied.json.errors[0].path).toBe(`parties/${PARTY_ID}/party.json`);
    expect(applied.json.errors[0].message).toContain(
      'несогласованное состояние',
    );
    expect(applied.json.errors[0].message).toContain('локации');
  });
});
