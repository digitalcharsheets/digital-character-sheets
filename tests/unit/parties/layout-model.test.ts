import { describe, expect, it } from 'vitest';

import {
  findFreePlacement,
  nextChapterOrder,
  nextLocationOrder,
  sortChapters,
  sortLocations,
  validateSceneLayout,
  type LayoutProblem,
  type LayoutProblemCode,
  type LayoutScene,
  type SceneLayoutInput,
} from '@/lib/parties/layout';
import { SCENE_LIMITS } from '@/lib/scene';

import { chapter, location } from '@tests/support/layout-fixtures';

const CH1 = 'ch_AAAAAAAAAA';
const CH2 = 'ch_BBBBBBBBBB';
const LOC1 = 'loc_AAAAAAAAAA';
const LOC2 = 'loc_BBBBBBBBBB';
const SC1 = 'sc_AAAAAAAAAA';
const SC2 = 'sc_BBBBBBBBBB';
const SC3 = 'sc_CCCCCCCCCC';
const T1 = '2026-12-16T09:00:00.000Z';
const T2 = '2026-12-16T10:00:00.000Z';

function id(prefix: 'ch' | 'loc' | 'sc', index: number): string {
  return `${prefix}_${String(index).padStart(10, '0')}`;
}

function grid(cols = 4, rows = 4): LayoutScene['grid'] {
  return { cols, rows, unit: 'ft', size: 5 };
}

function scene(o: Partial<LayoutScene> = {}): LayoutScene {
  return { id: SC1, grid: grid(), background: 'stone-dark', ...o };
}

function placedScene(o: Partial<LayoutScene> = {}): LayoutScene {
  return scene({ locationId: LOC1, ...o });
}

/** Сцена SC1 в локации LOC1; overrides могут снять или сменить родителя. */
const one = (
  o: Partial<LayoutScene> = {},
  x = 0,
  y = 0,
): Partial<SceneLayoutInput> => ({
  locations: [location({ scenes: [{ sceneId: SC1, x, y }] })],
  scenes: [placedScene({ id: SC1, ...o })],
});

/** Две сцены 4×4 в локации LOC1: SC1 в `a`, SC2 в `b`. */
const two = (
  a: [number, number],
  b: [number, number],
  first: Partial<LayoutScene> = {},
  second: Partial<LayoutScene> = {},
): Partial<SceneLayoutInput> => ({
  locations: [
    location({
      scenes: [
        { sceneId: SC1, x: a[0], y: a[1] },
        { sceneId: SC2, x: b[0], y: b[1] },
      ],
    }),
  ],
  scenes: [
    placedScene({ id: SC1, ...first }),
    placedScene({ id: SC2, ...second }),
  ],
});

const check = (input: Partial<SceneLayoutInput>) =>
  validateSceneLayout({
    chapters: [chapter()],
    locations: [],
    scenes: [],
    ...input,
  });

const fails = (
  input: Partial<SceneLayoutInput>,
  code: LayoutProblemCode,
  refs: Partial<LayoutProblem> = {},
) => expect(check(input)).toMatchObject({ ...refs, code });

/** Ряд из n сцен 4×4 в локации LOC1: 5 в строке, координаты кратны 4. */
function placedGrid(n: number) {
  const scenes = Array.from({ length: n }, (_, i) =>
    placedScene({ id: id('sc', i) }),
  );
  return {
    scenes,
    placements: scenes.map((s, i) => ({
      sceneId: s.id,
      x: (i % 5) * 4,
      y: Math.floor(i / 5) * 4,
    })),
  };
}

describe('validateSceneLayout', () => {
  it('принимает пустую раскладку, одиночные сцены и локацию', () => {
    expect(check({})).toBeNull();
    expect(
      check({
        scenes: [scene({ id: SC1, chapterId: CH1 }), scene({ id: SC2 })],
      }),
    ).toBeNull();
    // cols/rows у сцен разные; общими обязаны быть только unit/size.
    expect(check(two([0, 0], [4, 0], {}, { grid: grid(6, 4) }))).toBeNull();
  });

  it('держит лимиты 50 глав, 30 локаций и 20 сцен на локацию', () => {
    const chapters = Array.from(
      { length: SCENE_LIMITS.chaptersPerParty },
      (_, i) => chapter({ id: id('ch', i), order: i }),
    );
    expect(check({ chapters })).toBeNull();
    fails(
      { chapters: [...chapters, chapter({ id: id('ch', 50), order: 50 })] },
      'too_many_chapters',
    );

    const locations = Array.from(
      { length: SCENE_LIMITS.locationsPerParty },
      (_, i) => location({ id: id('loc', i), chapterId: id('ch', 0) }),
    );
    const oneChapter = [chapter({ id: id('ch', 0) })];
    expect(check({ chapters: oneChapter, locations })).toBeNull();
    fails(
      {
        chapters: oneChapter,
        locations: [
          ...locations,
          location({ id: id('loc', 30), chapterId: id('ch', 0) }),
        ],
      },
      'too_many_locations',
    );

    const atCapacity = (n: number) => {
      const { scenes, placements } = placedGrid(n);
      return { locations: [location({ scenes: placements })], scenes };
    };
    expect(check(atCapacity(20))).toBeNull();
    fails(atCapacity(21), 'too_many_scenes_in_location', { locationId: LOC1 });
  });

  it('ловит дубли id, имена и order', () => {
    const longChapter = 'x'.repeat(SCENE_LIMITS.chapterNameChars + 1);
    const longLocation = 'x'.repeat(SCENE_LIMITS.locationNameChars + 1);
    fails({ chapters: [chapter(), chapter()] }, 'duplicate_id', {
      chapterId: CH1,
    });
    fails({ locations: [location(), location()] }, 'duplicate_id', {
      locationId: LOC1,
    });
    fails({ scenes: [scene(), scene()] }, 'duplicate_id', { sceneId: SC1 });
    fails({ chapters: [chapter({ name: longChapter })] }, 'invalid_name');
    fails({ chapters: [chapter({ name: '  ' })] }, 'invalid_name', {
      chapterId: CH1,
    });
    fails({ chapters: [chapter({ order: -1 })] }, 'invalid_order', {
      chapterId: CH1,
    });
    fails({ locations: [location({ name: longLocation })] }, 'invalid_name', {
      locationId: LOC1,
    });
    fails({ locations: [location({ order: 2.5 })] }, 'invalid_order', {
      locationId: LOC1,
    });
  });

  it('fail closed на висячих ссылках', () => {
    fails({ locations: [location({ chapterId: CH2 })] }, 'unknown_chapter', {
      chapterId: CH2,
      locationId: LOC1,
    });
    fails({ scenes: [scene({ chapterId: CH2 })] }, 'unknown_chapter', {
      chapterId: CH2,
      sceneId: SC1,
    });
    fails({ scenes: [placedScene({ locationId: LOC2 })] }, 'unknown_location', {
      locationId: LOC2,
      sceneId: SC1,
    });
    fails(
      {
        locations: [location({ scenes: [{ sceneId: SC2, x: 0, y: 0 }] })],
        scenes: [placedScene({ id: SC1 })],
      },
      'unknown_scene',
      { sceneId: SC2, locationId: LOC1 },
    );
  });

  it('ловит сцену в двух локациях и дважды в одной', () => {
    fails(
      {
        locations: [
          location({ scenes: [{ sceneId: SC1, x: 0, y: 0 }] }),
          location({ id: LOC2, scenes: [{ sceneId: SC1, x: 8, y: 0 }] }),
        ],
        scenes: [placedScene({ id: SC1 })],
      },
      'duplicate_scene',
      { sceneId: SC1, locationId: LOC2 },
    );
    fails(
      {
        locations: [
          location({
            scenes: [
              { sceneId: SC1, x: 0, y: 0 },
              { sceneId: SC1, x: 8, y: 0 },
            ],
          }),
        ],
        scenes: [placedScene({ id: SC1 })],
      },
      'duplicate_scene',
      { sceneId: SC1, locationId: LOC1 },
    );
  });

  it('требует ровно одного родителя и согласия ссылок', () => {
    fails(one({ chapterId: CH1 }), 'scene_parent_mismatch', { sceneId: SC1 });
    // Сцена стоит в локации, но не объявляет её.
    fails(one({ locationId: undefined }), 'scene_parent_mismatch', {
      sceneId: SC1,
    });
    fails(
      one({ chapterId: CH1, locationId: undefined }),
      'scene_parent_mismatch',
      { sceneId: SC1 },
    );
    // Сцена объявляет локацию, но в ней не стоит.
    fails(
      { locations: [location()], scenes: [placedScene({ id: SC1 })] },
      'scene_parent_mismatch',
      { sceneId: SC1, locationId: LOC1 },
    );
  });

  it('сверяет сетку и фон сцены с локацией', () => {
    fails(one({ grid: { ...grid(), unit: 'm' } }), 'grid_mismatch', {
      sceneId: SC1,
      locationId: LOC1,
    });
    fails(one({ grid: { ...grid(), size: 10 } }), 'grid_mismatch');
    fails(one({ background: 'paper' }), 'background_mismatch', {
      sceneId: SC1,
      locationId: LOC1,
    });
  });

  it('не допускает пересечения, но разрешает стык по краю', () => {
    fails(two([0, 0], [2, 2]), 'placement_overlap', {
      sceneId: SC2,
      locationId: LOC1,
    });
    expect(check(two([0, 0], [4, 0]))).toBeNull();
    expect(check(two([0, 0], [0, 4]))).toBeNull();
  });

  it('требует целые неотрицательные координаты', () => {
    fails(one({}, -1, 0), 'invalid_position', {
      sceneId: SC1,
      locationId: LOC1,
    });
    fails(one({}, 0, 1.5), 'invalid_position');
    fails(one({}, 0.5, 0), 'invalid_position');
    expect(check(one())).toBeNull();
  });
});

describe('findFreePlacement', () => {
  it('ставит сцену в первую свободную позицию', () => {
    expect(findFreePlacement(location(), [])).toEqual({ x: 0, y: 0 });
    const taken = location({ scenes: [{ sceneId: SC1, x: 0, y: 0 }] });
    expect(findFreePlacement(taken, [scene()], grid())).toEqual({ x: 4, y: 0 });
    const gap = location({ scenes: [{ sceneId: SC1, x: 4, y: 0 }] });
    expect(findFreePlacement(gap, [scene()], grid())).toEqual({ x: 0, y: 0 });
  });

  it('ищет по строкам в пределах области', () => {
    const scenes = [SC1, SC2, SC3].map((sceneId) => scene({ id: sceneId }));
    const loc = location({
      scenes: [
        { sceneId: SC1, x: 0, y: 0 },
        { sceneId: SC2, x: 4, y: 0 },
        { sceneId: SC3, x: 0, y: 4 },
      ],
    });
    expect(findFreePlacement(loc, scenes, grid(), grid(8, 8))).toEqual({
      x: 4,
      y: 4,
    });
  });

  it('возвращает null, когда места нет', () => {
    const scenes = [SC1, SC2].map((sceneId) => scene({ id: sceneId }));
    const loc = location({
      scenes: [
        { sceneId: SC1, x: 0, y: 0 },
        { sceneId: SC2, x: 4, y: 0 },
      ],
    });
    expect(findFreePlacement(loc, scenes, grid(), grid(8, 4))).toBeNull();
    const area = grid(4, 4);
    expect(findFreePlacement(location(), [], grid(8, 8), area)).toBeNull();
    // В широкой области место находится сразу за занятыми сценами.
    expect(findFreePlacement(loc, scenes, grid(), grid(28, 16))).toEqual({
      x: 8,
      y: 0,
    });
  });

  it('fail closed на повреждённой расстановке и размере', () => {
    expect(findFreePlacement(location(), [], grid(0, 4))).toBeNull();
    expect(findFreePlacement(location(), [], grid(4, 2.5))).toBeNull();
    const s = placedScene({ id: SC1 });
    const badScene = location({ scenes: [{ sceneId: SC2, x: 0, y: 0 }] });
    const badPos = location({ scenes: [{ sceneId: SC1, x: 0.5, y: 0 }] });
    expect(findFreePlacement(badScene, [s], grid())).toBeNull();
    expect(findFreePlacement(badPos, [s], grid())).toBeNull();
  });
});

describe('порядок и сортировка', () => {
  it('сортирует главы и локации, не меняя вход, и считает следующий order', () => {
    const chapters = [
      chapter({ id: CH2, order: 1, createdAt: T2 }),
      chapter({ id: CH1, order: 0 }),
      chapter({ id: 'ch_CCCCCCCCCC', order: 1, createdAt: T1 }),
      chapter({ id: 'ch_DDDDDDDDDD', order: 1, createdAt: T1 }),
    ];
    expect(sortChapters(chapters).map((c) => c.id)).toEqual([
      CH1,
      'ch_CCCCCCCCCC',
      'ch_DDDDDDDDDD',
      CH2,
    ]);
    expect(chapters[0].id).toBe(CH2);

    const locations = [
      location({ id: LOC2, order: 2, createdAt: T1 }),
      location({ id: LOC1, order: 0 }),
      location({ id: 'loc_CCCCCCCCCC', order: 2, createdAt: T2 }),
    ];
    expect(sortLocations(locations).map((l) => l.id)).toEqual([
      LOC1,
      LOC2,
      'loc_CCCCCCCCCC',
    ]);
    expect(locations[0].id).toBe(LOC2);

    expect(nextChapterOrder([])).toBe(0);
    expect(
      nextChapterOrder([chapter({ order: 0 }), chapter({ id: CH2, order: 4 })]),
    ).toBe(5);
    expect(nextLocationOrder([])).toBe(0);
    expect(
      nextLocationOrder([
        location({ order: 3 }),
        location({ id: LOC2, order: 1 }),
      ]),
    ).toBe(4);
  });
});
