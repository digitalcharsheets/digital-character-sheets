import { describe, expect, it } from 'vitest';

import {
  normalizeSceneRecord,
  parseScenePatch,
  parseSceneValue,
  SCENE_LIMITS,
  SCENE_SCHEMA_VERSION,
  type ScenePortal,
  type SceneRecord,
} from '@/lib/scene';

import { makeTestScene } from '@tests/support/scene-fixtures';

const CHAPTER_ID = 'ch_0000000001';
const LOCATION_ID = 'loc_0000000001';
const TARGET_SCENE_ID = 'sc_BBBBBBBBBB';
const PORTAL_ID = 'po_0000000001';

function portal(overrides: Partial<ScenePortal> = {}): ScenePortal {
  return {
    id: PORTAL_ID,
    targetSceneId: TARGET_SCENE_ID,
    x: 2,
    y: 3,
    label: 'Выход',
    ...overrides,
  };
}

function sceneV5(overrides: Partial<SceneRecord> = {}): SceneRecord {
  return {
    ...makeTestScene(),
    chapterId: CHAPTER_ID,
    ...overrides,
  };
}

describe('сцена v5: родитель и совместимость', () => {
  it('принимает одиночную сцену в главе и сцену в локации', () => {
    const inChapter = parseSceneValue(sceneV5(), null, false);
    expect(inChapter).toMatchObject({
      v: 5,
      id: 'sc_AAAAAAAAAA',
      chapterId: CHAPTER_ID,
    });
    expect(inChapter).not.toHaveProperty('folder');
    expect(inChapter).not.toHaveProperty('locationId');
    expect(inChapter).not.toHaveProperty('portals');

    const inLocation = parseSceneValue(
      sceneV5({ chapterId: undefined, locationId: LOCATION_ID }),
      null,
      false,
    );
    expect(inLocation).toMatchObject({ v: 5, locationId: LOCATION_ID });
    expect(inLocation).not.toHaveProperty('chapterId');
  });

  it('допускает сцену без родителя', () => {
    const scene = parseSceneValue(
      sceneV5({ chapterId: undefined }),
      null,
      false,
    );
    expect(scene.chapterId).toBeUndefined();
    expect(scene.locationId).toBeUndefined();
  });

  it('запрещает folder и одновременных родителей', () => {
    expect(
      normalizeSceneRecord(
        sceneV5({ folder: 'Chapter 1' } as unknown as Partial<SceneRecord>),
      ),
    ).toBeNull();
    expect(
      normalizeSceneRecord(
        sceneV5({ locationId: LOCATION_ID, chapterId: CHAPTER_ID }),
      ),
    ).toBeNull();
  });

  it('проверяет формат id родителя', () => {
    expect(normalizeSceneRecord(sceneV5({ chapterId: 'bad' }))).toBeNull();
    expect(
      normalizeSceneRecord(sceneV5({ locationId: 'ch_0000000001' })),
    ).toBeNull();
    expect(
      normalizeSceneRecord(sceneV5({ chapterId: 'loc_0000000001' })),
    ).toBeNull();
  });

  it('не принимает v4 и не пропускает битое ядро сцены', () => {
    expect(
      normalizeSceneRecord({ ...sceneV5(), v: 4 } as unknown as SceneRecord),
    ).toBeNull();
    // Ядро v5 всё ещё проверяет геометрию/токены: битый токен не пройдёт.
    expect(
      normalizeSceneRecord(
        sceneV5({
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

  it('рантайм читает v5', () => {
    expect(SCENE_SCHEMA_VERSION).toBe(5);
    expect(normalizeSceneRecord(makeTestScene())).not.toBeNull();
    expect(normalizeSceneRecord(sceneV5())).not.toBeNull();
  });
});

describe('сцена v5: порталы', () => {
  const inLocation = (portals: unknown[]): SceneRecord =>
    sceneV5({
      chapterId: undefined,
      locationId: LOCATION_ID,
      portals: portals as ScenePortal[],
    });

  it('принимает валидные порталы в локации и отбрасывает неизвестные поля', () => {
    const parsed = parseSceneValue(
      inLocation([
        { ...portal(), extra: 'drop-me' },
        { id: 'po_0000000002', targetSceneId: 'sc_CCCCCCCCCC', x: 0, y: 0.5 },
      ]),
      null,
      false,
    );
    expect(parsed.portals).toEqual([
      {
        id: PORTAL_ID,
        targetSceneId: TARGET_SCENE_ID,
        x: 2,
        y: 3,
        label: 'Выход',
      },
      {
        id: 'po_0000000002',
        targetSceneId: 'sc_CCCCCCCCCC',
        x: 0,
        y: 0.5,
      },
    ]);
    expect(parsed.portals?.[0]).not.toHaveProperty('extra');
  });

  it('пустой массив порталов не хранится', () => {
    const parsed = parseSceneValue(inLocation([]), null, false);
    expect(parsed).not.toHaveProperty('portals');
  });

  it('запрещает порталы у сцены без locationId', () => {
    expect(normalizeSceneRecord(sceneV5({ portals: [portal()] }))).toBeNull();
    expect(
      normalizeSceneRecord(
        sceneV5({ chapterId: CHAPTER_ID, portals: [portal()] }),
      ),
    ).toBeNull();
  });

  it.each([
    ['битый id', { id: 'po_bad' }, 'portal id is invalid'],
    [
      'id токена вместо портала',
      { id: 'tk_0000000001' },
      'portal id is invalid',
    ],
    [
      'цель не sc_',
      { targetSceneId: 'loc_0000000001' },
      'portal.targetSceneId is invalid',
    ],
    [
      'цель — сама сцена',
      { targetSceneId: 'sc_AAAAAAAAAA' },
      'portal target cannot be the scene itself',
    ],
    ['x вне сетки', { x: 25 }, 'portal.x must be snapped'],
    ['x не по шагу 0.5', { x: 1.3 }, 'portal.x must be snapped'],
    ['y отрицательный', { y: -0.5 }, 'portal.y must be snapped'],
    ['пустая подпись', { label: '   ' }, 'portal.label is required'],
    ['длинная подпись', { label: 'x'.repeat(81) }, 'portal.label is longer'],
  ])('отклоняет портал: %s', (_name, change, message) => {
    expect(() =>
      parseSceneValue(inLocation([{ ...portal(), ...change }]), null, false),
    ).toThrow(message);
  });

  it('отклоняет дубли id и больше лимита порталов', () => {
    expect(() =>
      parseSceneValue(
        inLocation([portal(), portal({ targetSceneId: 'sc_CCCCCCCCCC' })]),
        null,
        false,
      ),
    ).toThrow('duplicate portal id');
    const many = Array.from(
      { length: SCENE_LIMITS.portalsPerScene + 1 },
      (_, index) =>
        portal({
          id: `po_${String(index + 1).padStart(10, '0')}`,
          targetSceneId: 'sc_CCCCCCCCCC',
        }),
    );
    expect(() => parseSceneValue(inLocation(many), null, false)).toThrow(
      `scene.portals is longer than ${SCENE_LIMITS.portalsPerScene}`,
    );
  });

  it('PATCH разбирает порталы: замена целиком, пустой массив — очистка', () => {
    const grid = makeTestScene().grid;
    expect(parseScenePatch({ portals: [portal()] }, grid)).toEqual({
      portals: [portal()],
    });
    expect(parseScenePatch({ portals: [] }, grid)).toEqual({ portals: [] });
    // Самоссылку патч не проверяет: цель может оказаться самой сценой только
    // после слияния с записью — это делает сервис, отвечая 409.
    expect(
      parseScenePatch(
        { portals: [portal({ targetSceneId: 'sc_AAAAAAAAAA' })] },
        grid,
      ).portals,
    ).toEqual([portal({ targetSceneId: 'sc_AAAAAAAAAA' })]);
    expect(() =>
      parseScenePatch({ portals: [portal({ x: 1.3 })] }, grid),
    ).toThrow('portal.x must be snapped');
    expect(() => parseScenePatch({ portals: 'oops' }, grid)).toThrow(
      'portals must be an array',
    );
  });

  it('порталы вписываются в новую сетку из PATCH', () => {
    const grid = makeTestScene().grid;
    expect(() =>
      parseScenePatch(
        { grid: { ...grid, cols: 4 }, portals: [portal({ x: 6 })] },
        grid,
      ),
    ).toThrow('portal.x must be snapped');
  });
});

describe('лимиты LOCATIONS и порталов в SCENE_LIMITS', () => {
  it('поднимает сцены до 200, задаёт лимиты глав/локаций и порталов', () => {
    expect(SCENE_LIMITS.scenesPerParty).toBe(200);
    expect(SCENE_LIMITS.chaptersPerParty).toBe(50);
    expect(SCENE_LIMITS.locationsPerParty).toBe(30);
    expect(SCENE_LIMITS.scenesPerLocation).toBe(20);
    expect(SCENE_LIMITS.chapterNameChars).toBe(80);
    expect(SCENE_LIMITS.locationNameChars).toBe(80);
    expect(SCENE_LIMITS.portalsPerScene).toBe(20);
  });
});
