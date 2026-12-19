import { describe, it } from 'vitest';

import {
  makeSceneV5,
  makeSceneV6,
  makeSceneV7,
  makeSceneV11,
  PARTY_SCENE_ID,
  SECOND_SCENE_ID,
} from '@tests/support/data-upgrade-fixtures';
import {
  LOCATED_SCENE_LOCATION_ID,
  seedLocatedSceneParty,
  setupSceneMigrationHarness,
} from '@tests/support/data-upgrade-harness';
import {
  expectSceneApplyRejected,
  scenePortal,
} from '@tests/support/data-upgrade-scenes-helpers';

/**
 * Порталы сцены-цели в столе: цель должна существовать среди сцен стола и
 * лежать в той же локации, что и источник; локация источника — в party.json.
 * Проверяется для входа v5/v6/v7/v8/v9/v10 и целевой v11; ошибка — без записи и без
 * `.bak`.
 */

const harness = setupSceneMigrationHarness();
const { seedParty, seedScene, chapterForDungeon } = harness;

const LOCATION_ID = LOCATED_SCENE_LOCATION_ID;

describe('сцены v5/v6/v7/v8/v9/v10/v11: кросс-файловая проверка порталов', () => {
  it('цель не существует среди сцен стола — ошибка', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [scenePortal({ targetSceneId: 'sc_0000000009' })],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(harness, 'не найдена среди сцен стола');
  });

  it('цель в другой локации — ошибка', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [scenePortal()],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: 'loc_0000000002' }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(harness, 'не в той же локации');
  });

  it('цель без локации (сцена в главе) — ошибка «не в той же локации»', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [scenePortal()],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, chapterId: chapterForDungeon() }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(harness, 'не в той же локации');
  });

  it('локация источника не найдена в party.json v3 — ошибка', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV5({
        id: PARTY_SCENE_ID,
        locationId: 'loc_0000000009',
        portals: [scenePortal()],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV5({ id: SECOND_SCENE_ID, locationId: 'loc_0000000009' }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(harness, 'локация сцены с порталами не найдена');
  });

  it('v6-вход: цель не существует — ошибка «сцена v6 невалидна»', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV6({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [scenePortal({ targetSceneId: 'sc_0000000009' })],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV6({ id: SECOND_SCENE_ID, locationId: LOCATION_ID }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(
      harness,
      'сцена v6 невалидна: portals[0]: цель sc_0000000009 не найдена',
    );
  });

  it('v6-вход: цель в главе, а не в локации источника — ошибка', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV6({
        id: PARTY_SCENE_ID,
        locationId: LOCATION_ID,
        portals: [scenePortal()],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV6({ id: SECOND_SCENE_ID, chapterId: chapterForDungeon() }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(
      harness,
      'сцена v6 невалидна: portals[0]: цель sc_0000000002 не в той же локации',
    );
  });

  it('v7-вход: цель не существует — ошибка «сцена v7 невалидна»', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV7({
        id: PARTY_SCENE_ID,
        portals: [scenePortal({ targetSceneId: 'sc_0000000009' })],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV7({
        id: SECOND_SCENE_ID,
        locationId: LOCATION_ID,
        portals: undefined,
      }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(
      harness,
      'сцена v7 невалидна: portals[0]: цель sc_0000000009 не найдена',
    );
  });

  it('v7-вход: цель в другой локации — ошибка', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV7({ id: PARTY_SCENE_ID, portals: [scenePortal()] }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV7({
        id: SECOND_SCENE_ID,
        locationId: 'loc_0000000002',
        portals: undefined,
      }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(
      harness,
      'сцена v7 невалидна: portals[0]: цель sc_0000000002 не в той же локации',
    );
  });

  it('v7-вход: локация источника не найдена в party.json — ошибка', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV7({
        id: PARTY_SCENE_ID,
        locationId: 'loc_0000000009',
        portals: [scenePortal()],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV7({
        id: SECOND_SCENE_ID,
        locationId: 'loc_0000000009',
        portals: undefined,
      }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(harness, 'локация сцены с порталами не найдена');
  });

  it('v11-цель: цель не существует — ошибка «сцена v11 невалидна»', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV11({
        id: PARTY_SCENE_ID,
        portals: [scenePortal({ targetSceneId: 'sc_0000000009' })],
      }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV11({
        id: SECOND_SCENE_ID,
        locationId: LOCATION_ID,
        portals: undefined,
      }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(
      harness,
      'сцена v11 невалидна: portals[0]: цель sc_0000000009 не найдена',
    );
  });

  it('v11-цель: цель в другой локации — ошибка', () => {
    seedLocatedSceneParty(seedParty);
    seedScene(
      makeSceneV11({ id: PARTY_SCENE_ID, portals: [scenePortal()] }),
      PARTY_SCENE_ID,
    );
    seedScene(
      makeSceneV11({
        id: SECOND_SCENE_ID,
        locationId: 'loc_0000000002',
        portals: undefined,
      }),
      SECOND_SCENE_ID,
    );
    expectSceneApplyRejected(
      harness,
      'сцена v11 невалидна: portals[0]: цель sc_0000000002 не в той же локации',
    );
  });
});
