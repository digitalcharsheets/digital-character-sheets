import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  normalizeSceneRecordV4,
  parseSceneValueV4,
  SCENE_LIMITS,
  SCENE_SCHEMA_VERSION,
  SCENE_SCHEMA_VERSION_V4,
} from '@/lib/scene';

import { makeTestScene, TEST_SCENE_GRID } from '@tests/support/scene-fixtures';

const CHAPTER_ID = 'ch_0000000001';
const LOCATION_ID = 'loc_0000000001';

function sceneV4(overrides: Record<string, unknown> = {}) {
  return {
    ...makeTestScene(),
    v: 4,
    chapterId: CHAPTER_ID,
    ...overrides,
  };
}

describe('сцена v4: родитель и совместимость', () => {
  it('принимает одиночную сцену в главе и сцену в локации', () => {
    const inChapter = parseSceneValueV4(sceneV4(), null, false);
    expect(inChapter).toMatchObject({
      v: 4,
      id: 'sc_AAAAAAAAAA',
      chapterId: CHAPTER_ID,
    });
    expect(inChapter).not.toHaveProperty('folder');
    expect(inChapter).not.toHaveProperty('locationId');

    const inLocation = parseSceneValueV4(
      sceneV4({ chapterId: undefined, locationId: LOCATION_ID }),
      null,
      false,
    );
    expect(inLocation).toMatchObject({ v: 4, locationId: LOCATION_ID });
    expect(inLocation).not.toHaveProperty('chapterId');
  });

  it('допускает сцену без родителя', () => {
    const scene = parseSceneValueV4(
      sceneV4({ chapterId: undefined }),
      null,
      false,
    );
    expect(scene.chapterId).toBeUndefined();
    expect(scene.locationId).toBeUndefined();
  });

  it('запрещает folder и одновременных родителей', () => {
    expect(normalizeSceneRecordV4(sceneV4({ folder: 'Chapter 1' }))).toBeNull();
    expect(
      normalizeSceneRecordV4(
        sceneV4({ locationId: LOCATION_ID, chapterId: CHAPTER_ID }),
      ),
    ).toBeNull();
  });

  it('проверяет формат id родителя', () => {
    expect(normalizeSceneRecordV4(sceneV4({ chapterId: 'bad' }))).toBeNull();
    expect(
      normalizeSceneRecordV4(sceneV4({ locationId: 'ch_0000000001' })),
    ).toBeNull();
    expect(
      normalizeSceneRecordV4(sceneV4({ chapterId: 'loc_0000000001' })),
    ).toBeNull();
  });

  it('не принимает v3 и не пропускает битое ядро сцены', () => {
    expect(normalizeSceneRecordV4(makeTestScene())).toBeNull();
    // Ядро v3 всё ещё проверяет геометрию/токены: битый токен не пройдёт.
    expect(
      normalizeSceneRecordV4(
        sceneV4({
          tokens: [
            {
              id: 'tk_AAAAAAAAAA',
              kind: 'enemy',
              label: '',
              x: 0,
              y: 0,
              size: 1,
              visible: true,
              showHp: false,
            },
          ],
        }),
      ),
    ).toBeNull();
  });

  it('рантайм пока остаётся на v3', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(3);
    expect(SCENE_SCHEMA_VERSION_V4).toBe(4);
    expect(normalizeSceneRecord(makeTestScene())).not.toBeNull();
    expect(normalizeSceneRecord(sceneV4())).toBeNull();
  });
});

describe('лимиты LOCATIONS в SCENE_LIMITS', () => {
  it('поднимает сцены до 200 и задаёт лимиты глав/локаций', () => {
    expect(SCENE_LIMITS.scenesPerParty).toBe(200);
    expect(SCENE_LIMITS.chaptersPerParty).toBe(50);
    expect(SCENE_LIMITS.locationsPerParty).toBe(30);
    expect(SCENE_LIMITS.scenesPerLocation).toBe(20);
    expect(SCENE_LIMITS.chapterNameChars).toBe(80);
    expect(SCENE_LIMITS.locationNameChars).toBe(80);
    expect(TEST_SCENE_GRID.cols).toBe(24);
  });
});
