import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';
import { normalizePartyRecord } from '@/lib/parties/record';

import {
  chapterIdForFolder,
  makeChapter,
  makeLocation,
  makePartyV1,
  makePartyV3,
  makePartyV4,
  makePartyV5,
  makeSceneV2,
  makeSceneV3,
  makeSceneV4,
  makeSceneV11,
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
 * повтор видит party v4 и добирает сцены по именам существующих глав, не
 * создавая дублей; id/active/order и `.bak` сохраняются. Целевой стол v4 с
 * локацией и сценой v9 — no-op; сцена v4 в такой локации мигрирует шагом
 * 4→9 (родитель и локация сохраняются); вход v3 с локацией получает холст по
 * bbox; локации + сцены v1–v3 — fail-closed.
 */

const { workspace, args, partyFile, sceneFile, seedParty, seedScene } =
  setupUpgradeHarness();

const LOCATION_ID = 'loc_0000000001';

/**
 * Стол с главой и локацией; сцена `scene` кладётся в неё. Версия стола —
 * 5 (целевая, с холстом и флагом видимости), 4 (вход 0.57) или 3 (вход 0.52).
 */
function seedLocationParty(
  scene: Record<string, unknown>,
  partyVersion: 3 | 4 | 5 = 4,
): void {
  const chapter = makeChapter('Глава', 0);
  const location = makeLocation(chapter.id, {
    id: LOCATION_ID,
    scenes: [{ sceneId: SECOND_SCENE_ID, x: 0, y: 0 }],
  });
  const base = {
    ownerUid: newUid(),
    chapters: [chapter],
    sceneOrder: [SECOND_SCENE_ID],
    activeSceneId: SECOND_SCENE_ID,
  };
  if (partyVersion === 5) {
    seedParty(makePartyV5({ ...base, locations: [location] }));
  } else if (partyVersion === 4) {
    seedParty(makePartyV4({ ...base, locations: [location] }));
  } else {
    const { cols: _cols, rows: _rows, ...withoutCanvas } = location;
    seedParty(makePartyV3({ ...base, locations: [withoutCanvas] }));
  }
  seedScene(scene, SECOND_SCENE_ID);
}

describe('частичный сбой и повтор', () => {
  it('party v3 + сцена v3: глава ищется по имени, стол получает v5 и холст', () => {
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

    // План: стол 3→4 и сцена v3→v9; на dry-run файлы не меняются.
    const before = snapshotTree(workspace.root);
    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(
      (dry.json.changes as Array<Record<string, any>>).map((c) => c.kind),
    ).toEqual(['party', 'scene']);
    expect(dry.json.changes[0]).toMatchObject({
      fromVersion: 3,
      toVersion: 5,
      details: {
        chaptersCreated: 0,
        chaptersTotal: 1,
        locationsResized: 0,
        revFrom: 8,
        revTo: 9,
      },
    });
    // id существующей главы, а не пересчитанный детерминированный.
    expect(dry.json.changes[1].details.chapterId).toBe('ch_0000000001');
    expect(snapshotTree(workspace.root)).toEqual(before);

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.changes).toHaveLength(2);
    expect(applied.json.counts).toMatchObject({
      parties: { scanned: 1, changed: 1, unchanged: 0 },
      scenes: { scanned: 1, changed: 1, unchanged: 0 },
      chaptersCreated: 0,
      scenesMigrated: 1,
    });

    const party = readJsonFile<Record<string, any>>(partyFile());
    expect(party.v).toBe(5);
    expect(party.rev).toBe(9);
    expect(party.chapters.map((ch: any) => ch.id)).toEqual(['ch_0000000001']);
    expect(party.locations).toEqual([]);
    expect(normalizePartyRecord(party)).not.toBeNull();
    expect(readJsonFile(`${partyFile()}.bak`)).toEqual(JSON.parse(partyBefore));

    const scene = readJsonFile<Record<string, any>>(sceneFile(SECOND_SCENE_ID));
    expect(scene.v).toBe(11);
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

    // party.json уже v5 с обеими главами; .bak — исходный v1.
    const partyAfterFailure = readJsonFile<Record<string, any>>(partyFile());
    expect(partyAfterFailure.v).toBe(5);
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
      11,
    );
    expect(
      readJsonFile<Record<string, any>>(sceneFile(PARTY_SCENE_ID)).chapterId,
    ).toBe(chapterIdForFolder(PARTY_ID, 'Глава A'));
    expect(
      readJsonFile<Record<string, any>>(sceneFile(SECOND_SCENE_ID)).v,
    ).toBe(2);

    // Убираем инъекцию и повторяем: стол уже v5, сцена добирается по главе.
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
    expect(secondScene.v).toBe(11);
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

describe('стол с локациями: v5 no-op и вход v3 с холстом', () => {
  it('party v5 с валидной локацией и сцена v11 — no-op, без записи', () => {
    seedLocationParty(
      makeSceneV11({
        id: SECOND_SCENE_ID,
        locationId: LOCATION_ID,
        portals: undefined,
      }),
      5,
    );
    const before = snapshotTree(workspace.root);

    expectNoopDryRun(args('--dry-run'), workspace.root, before, {
      parties: { scanned: 1, changed: 0, unchanged: 1 },
      scenes: { scanned: 1, changed: 0, unchanged: 1 },
    });
    expectNoopApply(args('--apply'), workspace.root, before);
  });

  it('party v5 с локацией и сцена v4 — мигрирует 4→11, локация и rev сохраняются', () => {
    seedLocationParty(
      makeSceneV4({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
      5,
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
    expect(scene.v).toBe(11);
    expect(scene.rev).toBe(original.rev + 1);
    expect(scene.locationId).toBe(LOCATION_ID);
    expect(scene.chapterId).toBeUndefined();
    expect(scene.portals).toBeUndefined();
    expect(readJsonFile(`${sceneFile(SECOND_SCENE_ID)}.bak`)).toEqual(original);

    const again = runUpgradeJson(args('--apply'));
    expect(again.status).toBe(0);
    expect(again.json.changes).toEqual([]);
  });

  it('party v3 с локацией и сценой v11: стол получает v5 и холст по bbox сцены', () => {
    seedLocationParty(
      makeSceneV11({
        id: SECOND_SCENE_ID,
        locationId: LOCATION_ID,
        portals: undefined,
      }),
      3,
    );
    const partyBefore = readJsonFile<Record<string, any>>(partyFile());
    const sceneBefore = readJsonFile<Record<string, any>>(
      sceneFile(SECOND_SCENE_ID),
    );

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.changes).toHaveLength(1);
    expect(dry.json.changes[0]).toMatchObject({
      kind: 'party',
      fromVersion: 3,
      toVersion: 5,
      details: {
        locationsTotal: 1,
        locationsResized: 1,
        revFrom: partyBefore.rev,
        revTo: partyBefore.rev + 1,
      },
    });

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.counts).toMatchObject({
      parties: { scanned: 1, changed: 1, unchanged: 0 },
      scenes: { scanned: 1, changed: 0, unchanged: 1 },
    });
    const party = readJsonFile<Record<string, any>>(partyFile());
    expect(party.v).toBe(5);
    expect(party.rev).toBe(partyBefore.rev + 1);
    expect(party.locations).toHaveLength(1);
    expect(party.locations[0]).toMatchObject({
      id: LOCATION_ID,
      cols: 48,
      rows: 32,
      scenes: [{ sceneId: SECOND_SCENE_ID, x: 0, y: 0 }],
    });
    expect(normalizePartyRecord(party)).not.toBeNull();
    expect(readJsonFile(`${partyFile()}.bak`)).toEqual(partyBefore);
    // Сцена v9 уже целевая и не переписывается.
    expect(readJsonFile(sceneFile(SECOND_SCENE_ID))).toEqual(sceneBefore);

    const again = runUpgradeJson(args('--apply'));
    expect(again.status).toBe(0);
    expect(again.json.changes).toEqual([]);
  });

  it('party v3 с локацией и сценой v3 — несогласованное состояние, без записи', () => {
    seedLocationParty(
      makeSceneV3({ id: SECOND_SCENE_ID, folder: 'Подземелье' }),
      3,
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
