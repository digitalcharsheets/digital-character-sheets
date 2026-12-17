import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  makeChapter,
  makeLocation,
  makePartyV3,
  makeSceneV5,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
} from '@tests/support/data-upgrade-fixtures';
import {
  setupUpgradeHarness,
  type UpgradeTestHarness,
} from '@tests/support/data-upgrade-harness';

/**
 * Смешанный вход 0.52+: стол ещё v3 (без холста), сцены уже v5 (с порталами).
 * Один запуск поднимает стол 3→4 (холст по bbox) и сцены 5→6; шаг 5→6 не
 * добавляет `path`/`groupId`, локация и порталы сохраняются, повтор — no-op.
 */

const LOCATION_ID = 'loc_0000000001';

const { args, partyFile, sceneFile, seedParty, seedScene } =
  setupUpgradeHarness();

/** Стол v3 с главой и локацией без холста; сцена ставится в локацию. */
function seedLegacyLocationParty(
  harness: Pick<UpgradeTestHarness, 'seedParty' | 'seedScene'>,
  scene: Record<string, unknown>,
): void {
  const chapter = makeChapter('Глава', 0);
  const location = makeLocation(chapter.id, {
    id: LOCATION_ID,
    scenes: [{ sceneId: SECOND_SCENE_ID, x: 0, y: 0 }],
  });
  const { cols: _cols, rows: _rows, ...withoutCanvas } = location;
  harness.seedParty(
    makePartyV3({
      ownerUid: newUid(),
      chapters: [chapter],
      locations: [withoutCanvas],
      sceneOrder: [SECOND_SCENE_ID],
      activeSceneId: SECOND_SCENE_ID,
    }),
  );
  harness.seedScene(scene, SECOND_SCENE_ID);
}

describe('party v3 + сцена v5: смешанный вход', () => {
  it('стол 3→4 и сцена 5→6 за один запуск; холст, локация и .bak корректны', () => {
    seedLegacyLocationParty(
      { seedParty, seedScene },
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
    );
    const partyBefore = readJsonFile<Record<string, any>>(partyFile());
    const sceneBefore = readJsonFile<Record<string, any>>(
      sceneFile(SECOND_SCENE_ID),
    );

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(
      (dry.json.changes as Array<Record<string, any>>).map((c) => c.kind),
    ).toEqual(['party', 'scene']);
    expect(dry.json.changes[0]).toMatchObject({
      kind: 'party',
      fromVersion: 3,
      toVersion: 4,
    });
    expect(dry.json.changes[1]).toMatchObject({
      kind: 'scene',
      fromVersion: 5,
      toVersion: 6,
    });

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    const party = readJsonFile<Record<string, any>>(partyFile());
    expect(party.v).toBe(4);
    expect(party.locations).toHaveLength(1);
    expect(party.locations[0]).toMatchObject({
      id: LOCATION_ID,
      cols: 48,
      rows: 32,
      scenes: [{ sceneId: SECOND_SCENE_ID, x: 0, y: 0 }],
    });
    const scene = readJsonFile<Record<string, any>>(sceneFile(SECOND_SCENE_ID));
    expect(scene.v).toBe(6);
    expect(scene.rev).toBe(sceneBefore.rev + 1);
    expect(scene.locationId).toBe(LOCATION_ID);
    expect(scene.chapterId).toBeUndefined();
    expect(scene.portals).toBeUndefined();
    expect(JSON.stringify(scene)).not.toContain('groupId');
    expect(JSON.stringify(scene)).not.toContain('"kind":"path"');
    expect(readJsonFile(`${sceneFile(SECOND_SCENE_ID)}.bak`)).toEqual(
      sceneBefore,
    );
    expect(readJsonFile(`${partyFile()}.bak`)).toEqual(partyBefore);

    const again = runUpgradeJson(args('--apply'));
    expect(again.status).toBe(0);
    expect(again.json.changes).toEqual([]);
  });
});
