import { describe, expect, it } from 'vitest';

import { newUid } from '@/lib/ids';

import {
  BASELINE_SCENE_ID,
  makeChapter,
  makeLocation,
  makePartyV3,
  makeSceneV4,
  makeSceneV5,
  makeSceneV6,
  PARTY_SCENE_ID,
  readJsonFile,
  runUpgradeJson,
  SECOND_SCENE_ID,
} from '@tests/support/data-upgrade-fixtures';
import {
  setupUpgradeHarness,
  type UpgradeTestHarness,
} from '@tests/support/data-upgrade-harness';
import { scenePortal } from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Смешанный вход 0.52+: стол ещё v3 (без холста), сцены уже v4/v5/v6. Один
 * запуск поднимает стол 3→4 (холст по bbox) и сцены до 9: v4 → 9, v5 → 9,
 * v6 → 9 (path → C-контур); локации, порталы и родитель сохраняются, повтор —
 * no-op.
 */

const LOCATION_ID = 'loc_0000000001';

const { args, partyFile, sceneFile, seedParty, seedScene } =
  setupUpgradeHarness();

/** Стол v3 с главой и локацией без холста; сцены ставит сам тест. */
function seedLegacyLocationParty(
  harness: Pick<UpgradeTestHarness, 'seedParty'>,
  sceneIds: string[],
): void {
  const chapter = makeChapter('Глава', 0);
  const location = makeLocation(chapter.id, {
    id: LOCATION_ID,
    scenes: sceneIds.map((sceneId, index) => ({
      sceneId,
      x: index * 24,
      y: 0,
    })),
  });
  const { cols: _cols, rows: _rows, ...withoutCanvas } = location;
  harness.seedParty(
    makePartyV3({
      ownerUid: newUid(),
      chapters: [chapter],
      locations: [withoutCanvas],
      sceneOrder: sceneIds,
      activeSceneId: sceneIds[0],
    }),
  );
}

describe('party v3 + сцена v5: смешанный вход', () => {
  it('стол 3→4 и сцена 5→7 за один запуск; холст, локация и .bak корректны', () => {
    seedLegacyLocationParty({ seedParty }, [SECOND_SCENE_ID]);
    seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
      SECOND_SCENE_ID,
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
      toVersion: 5,
    });
    expect(dry.json.changes[1]).toMatchObject({
      kind: 'scene',
      fromVersion: 5,
      toVersion: 11,
    });

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.errors).toEqual([]);
    const party = readJsonFile<Record<string, any>>(partyFile());
    expect(party.v).toBe(5);
    expect(party.locations).toHaveLength(1);
    expect(party.locations[0]).toMatchObject({
      id: LOCATION_ID,
      cols: 48,
      rows: 32,
      scenes: [{ sceneId: SECOND_SCENE_ID, x: 0, y: 0 }],
    });
    const scene = readJsonFile<Record<string, any>>(sceneFile(SECOND_SCENE_ID));
    expect(scene.v).toBe(11);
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

describe('party v3 + сцены v4/v5/v6: все версии сходятся в v11', () => {
  it('холст по bbox, v4/v5/v6 → 11, порталы и path-конверсия сохраняются', () => {
    seedLegacyLocationParty({ seedParty }, [
      PARTY_SCENE_ID,
      SECOND_SCENE_ID,
      BASELINE_SCENE_ID,
    ]);
    seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [scenePortal({ targetSceneId: SECOND_SCENE_ID })],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV4({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
      SECOND_SCENE_ID,
    );
    const pathPrimitive = {
      id: 'sp_0000000011',
      kind: 'path',
      role: 'decor',
      opacity: 1,
      points: [
        { x: 1, y: 1 },
        { x: 3, y: 2 },
        { x: 5, y: 1 },
      ],
      closed: false,
      width: 0.4,
      groupId: 'grp_0000000001',
    };
    seedScene(
      makeSceneV6({
        id: BASELINE_SCENE_ID,
        locationId: LOCATION_ID,
        primitives: [pathPrimitive],
      }),
      BASELINE_SCENE_ID,
    );

    const dry = runUpgradeJson(args('--dry-run'));
    expect(dry.status).toBe(2);
    expect(dry.json.errors).toEqual([]);
    const changes = dry.json.changes as Array<Record<string, any>>;
    expect(changes.map((change) => change.kind)).toEqual([
      'party',
      'scene',
      'scene',
      'scene',
    ]);
    expect(changes[0]).toMatchObject({
      kind: 'party',
      fromVersion: 3,
      toVersion: 5,
    });
    expect(
      changes.slice(1).map((change) => [change.fromVersion, change.toVersion]),
    ).toEqual([
      [5, 11],
      [4, 11],
      [6, 11],
    ]);
    const pathChange = changes.find((change) =>
      change.path.endsWith(`${BASELINE_SCENE_ID}.json`),
    );
    expect(pathChange!.details).toMatchObject({
      pathsConverted: 1,
      segmentsConverted: 2,
    });

    const applied = runUpgradeJson(args('--apply'));
    expect(applied.status).toBe(0);
    expect(applied.json.counts).toMatchObject({
      parties: { scanned: 1, changed: 1, unchanged: 0 },
      scenes: { scanned: 3, changed: 3, unchanged: 0 },
      scenesMigrated: 3,
    });

    const party = readJsonFile<Record<string, any>>(partyFile());
    expect(party.v).toBe(5);
    // Три сцены 24×16 в (0,0), (24,0), (48,0) → bbox 72×16 → 72×32.
    expect(party.locations[0]).toMatchObject({
      id: LOCATION_ID,
      cols: 72,
      rows: 32,
    });

    const source = readJsonFile<Record<string, any>>(sceneFile(PARTY_SCENE_ID));
    expect(source.v).toBe(11);
    expect(source.locationId).toBe(LOCATION_ID);
    expect(source.portals).toEqual([
      scenePortal({ targetSceneId: SECOND_SCENE_ID }),
    ]);

    const second = readJsonFile<Record<string, any>>(
      sceneFile(SECOND_SCENE_ID),
    );
    expect(second.v).toBe(11);
    expect(second.locationId).toBe(LOCATION_ID);
    expect(second.portals).toBeUndefined();

    const third = readJsonFile<Record<string, any>>(
      sceneFile(BASELINE_SCENE_ID),
    );
    expect(third.v).toBe(11);
    expect(third.locationId).toBe(LOCATION_ID);
    expect(third.primitives[0]).toMatchObject({
      kind: 'path',
      fillRule: 'evenodd',
      width: 0.4,
      groupId: 'grp_0000000001',
    });
    expect(third.primitives[0].points).toBeUndefined();
    expect(third.primitives[0].contours[0].segments).toHaveLength(2);

    const again = runUpgradeJson(args('--apply'));
    expect(again.status).toBe(0);
    expect(again.json.changes).toEqual([]);
  });
});
