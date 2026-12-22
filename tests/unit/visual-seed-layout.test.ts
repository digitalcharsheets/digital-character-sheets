import { describe, expect, it } from 'vitest';

import {
  validateSceneLayout,
  type LayoutScene,
  type PartyChapterRecord,
  type PartyLocationRecord,
} from '@/lib/parties/layout';
import { parseSceneValue, type SceneRecord } from '@/lib/scene';

import {
  buildBridgeOverCanyon,
  buildCampByTheRiver,
  buildCollapsedCorridor,
  buildEastChamber,
  buildHallOfTheDrowned,
  CORRIDOR_EXPECTED,
  EAST_EXPECTED,
  FLOODED_CRYPT_CANVAS,
  FLOODED_CRYPT_LAYOUT,
  FLOODED_CRYPT_NAME,
  HALL_EXPECTED,
} from '@tests/support/visual-seed-scenes';

/**
 * ─── LANDMARK: VISUAL SEED LOCATION LAYOUT ────────────────────────────────
 * Раскладка локации «Flooded crypt» в visual-сидах: холст 48×32, 2D-сетка
 * (зал слева, коридор и восточный зал столбцом справа), переходы по дверям и
 * серверный `validateSceneLayout`. Содержимое сцен и лимиты проверяет
 * `visual-seed-scenes.test.ts`; здесь — только геометрия локации и порталы.
 */

const STAMP = {
  createdAt: '2026-01-10T10:00:00.000Z',
  updatedAt: '2026-01-11T10:00:00.000Z',
  rev: 1,
};
const SCENE_IDS = {
  bridge: 'sc_0000000001',
  camp: 'sc_0000000002',
  hall: 'sc_0000000003',
  corridor: 'sc_0000000004',
  east: 'sc_0000000005',
};
const CHAPTER_ID = 'ch_0000000001';
const LOCATION_ID = 'loc_0000000001';
const PC = { memberId: 'm_0000000001', characterId: 'visualseedpc' };
const NPC_CHARACTER = 'visualseednpc';
const targets = {
  hall: SCENE_IDS.hall,
  corridor: SCENE_IDS.corridor,
  east: SCENE_IDS.east,
};
const half = (value: number) => Number.isInteger(value * 2);

function parseStrict(scene: SceneRecord): SceneRecord {
  return parseSceneValue(scene, new Set([PC.memberId]), true);
}

function buildScenes() {
  return {
    display: {
      bridge: buildBridgeOverCanyon({
        id: SCENE_IDS.bridge,
        chapterId: CHAPTER_ID,
        pc: PC,
        npcCharacterId: NPC_CHARACTER,
        ...STAMP,
      }),
      camp: buildCampByTheRiver({ id: SCENE_IDS.camp, ...STAMP }),
      hall: buildHallOfTheDrowned({
        id: SCENE_IDS.hall,
        locationId: LOCATION_ID,
        targets,
        pc: PC,
        npcCharacterId: NPC_CHARACTER,
        round: 2,
        ...STAMP,
      }),
      corridor: buildCollapsedCorridor({
        id: SCENE_IDS.corridor,
        locationId: LOCATION_ID,
        targets,
        ...STAMP,
      }),
      east: buildEastChamber({
        id: SCENE_IDS.east,
        locationId: LOCATION_ID,
        targets,
        withTokens: true,
        ...STAMP,
      }),
    },
    run: {
      hall: buildHallOfTheDrowned({
        id: SCENE_IDS.hall,
        locationId: LOCATION_ID,
        targets,
        pc: PC,
        round: 2,
        ...STAMP,
      }),
      corridor: buildCollapsedCorridor({
        id: SCENE_IDS.corridor,
        locationId: LOCATION_ID,
        targets,
        ...STAMP,
      }),
      east: buildEastChamber({
        id: SCENE_IDS.east,
        locationId: LOCATION_ID,
        targets,
        withTokens: false,
        ...STAMP,
      }),
      camp: buildCampByTheRiver({
        id: SCENE_IDS.camp,
        chapterId: CHAPTER_ID,
        ...STAMP,
      }),
    },
  };
}

interface Spot {
  x: number;
  y: number;
}

function layoutInput(
  scenes: {
    bridge?: SceneRecord;
    camp: SceneRecord;
    hall: SceneRecord;
    corridor: SceneRecord;
    east: SceneRecord;
  },
  eastAt: Spot = {
    x: FLOODED_CRYPT_LAYOUT.scenes.east.x,
    y: FLOODED_CRYPT_LAYOUT.scenes.east.y,
  },
): {
  chapters: PartyChapterRecord[];
  locations: PartyLocationRecord[];
  scenes: LayoutScene[];
} {
  const location: PartyLocationRecord = {
    id: LOCATION_ID,
    chapterId: CHAPTER_ID,
    name: FLOODED_CRYPT_NAME,
    order: 0,
    cols: FLOODED_CRYPT_CANVAS.cols,
    rows: FLOODED_CRYPT_CANVAS.rows,
    grid: FLOODED_CRYPT_LAYOUT.grid,
    background: FLOODED_CRYPT_LAYOUT.background,
    visibleToPlayers: false,
    scenes: [
      {
        sceneId: scenes.hall.id,
        x: FLOODED_CRYPT_LAYOUT.scenes.hall.x,
        y: FLOODED_CRYPT_LAYOUT.scenes.hall.y,
      },
      {
        sceneId: scenes.corridor.id,
        x: FLOODED_CRYPT_LAYOUT.scenes.corridor.x,
        y: FLOODED_CRYPT_LAYOUT.scenes.corridor.y,
      },
      { sceneId: scenes.east.id, x: eastAt.x, y: eastAt.y },
    ],
    createdAt: STAMP.createdAt,
    updatedAt: STAMP.updatedAt,
  };
  const chapter: PartyChapterRecord = {
    id: CHAPTER_ID,
    name: 'Chapter 1',
    order: 0,
    createdAt: STAMP.createdAt,
    updatedAt: STAMP.updatedAt,
  };
  const layoutScene = (scene: SceneRecord): LayoutScene => ({
    id: scene.id,
    grid: scene.grid,
    background: scene.background,
    ...(scene.locationId === undefined ? {} : { locationId: scene.locationId }),
    ...(scene.chapterId === undefined ? {} : { chapterId: scene.chapterId }),
    ...(scene.portals === undefined ? {} : { portals: scene.portals }),
  });
  return {
    chapters: [chapter],
    locations: [location],
    scenes: [
      ...(scenes.bridge ? [layoutScene(scenes.bridge)] : []),
      layoutScene(scenes.hall),
      layoutScene(scenes.corridor),
      layoutScene(scenes.east),
      layoutScene(scenes.camp),
    ],
  };
}

describe('visual-сиды: 2D-раскладка локации и переходы', () => {
  it('холст 48×32, сцены-пресеты стоят 2D-сеткой без пересечений', () => {
    expect(FLOODED_CRYPT_CANVAS).toEqual({ cols: 48, rows: 32 });
    expect(FLOODED_CRYPT_LAYOUT.scenes).toMatchObject({
      hall: { name: 'Hall of the drowned', x: 0, y: 0 },
      corridor: { name: 'Collapsed corridor', x: 24, y: 0 },
      east: { name: 'East chamber', x: 24, y: 12 },
    });
    // Размеры сцен — из пресетов 24×16 / 16×12; раскладка не «лента»: у сцен
    // разные и строки, и столбцы, а нижний ряд занят восточным залом.
    expect(
      Object.values(FLOODED_CRYPT_LAYOUT.scenes).map((scene) => [
        scene.grid.cols,
        scene.grid.rows,
      ]),
    ).toEqual([
      [24, 16],
      [16, 12],
      [24, 16],
    ]);
    expect(
      new Set(
        Object.values(FLOODED_CRYPT_LAYOUT.scenes).map((scene) => scene.y),
      ),
    ).toEqual(new Set([0, 12]));

    const rects = Object.values(FLOODED_CRYPT_LAYOUT.scenes).map((scene) => ({
      name: scene.name,
      x: scene.x,
      y: scene.y,
      cols: scene.grid.cols,
      rows: scene.grid.rows,
    }));
    for (const rect of rects) {
      expect(
        rect.x + rect.cols,
        `${rect.name}: ширина холста`,
      ).toBeLessThanOrEqual(FLOODED_CRYPT_CANVAS.cols);
      expect(
        rect.y + rect.rows,
        `${rect.name}: высота холста`,
      ).toBeLessThanOrEqual(FLOODED_CRYPT_CANVAS.rows);
    }
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i]!;
        const b = rects[j]!;
        const overlap =
          a.x < b.x + b.cols &&
          b.x < a.x + a.cols &&
          a.y < b.y + b.rows &&
          b.y < a.y + a.rows;
        expect(overlap, `${a.name} и ${b.name} пересекаются`).toBe(false);
      }
    }
  });

  it('раскладка ТВ- и ведение-сидов проходит validateSceneLayout', () => {
    const { display, run } = buildScenes();
    const parsedDisplay = Object.fromEntries(
      Object.entries(display).map(([key, scene]) => [key, parseStrict(scene)]),
    ) as Record<keyof typeof display, SceneRecord>;
    const parsedRun = Object.fromEntries(
      Object.entries(run).map(([key, scene]) => [key, parseStrict(scene)]),
    ) as Record<keyof typeof run, SceneRecord>;

    expect(validateSceneLayout(layoutInput(parsedDisplay))).toBeNull();
    expect(validateSceneLayout(layoutInput(parsedRun))).toBeNull();

    // Валидатор действительно ловит выход за холст и наложение: иначе
    // «нулевой» результат выше ничего бы не доказывал.
    expect(
      validateSceneLayout(layoutInput(parsedDisplay, { x: 26, y: 12 }))?.code,
    ).toBe('scene_out_of_canvas');
    expect(
      validateSceneLayout(layoutInput(parsedDisplay, { x: 24, y: 0 }))?.code,
    ).toBe('placement_overlap');
  });

  it('переходы ведут по дверям в обе стороны и только внутри локации', () => {
    const { display, run } = buildScenes();
    const scenes = Object.fromEntries(
      Object.entries(display).map(([key, scene]) => [key, parseStrict(scene)]),
    ) as Record<keyof typeof display, SceneRecord>;
    const runHall = parseStrict(run.hall);

    // Зал → коридор и восточный зал; коридор → зал и восточный зал;
    // восточный зал → коридор и зал. Координаты порталов — на дверях.
    expect(scenes.hall.portals?.map((portal) => portal.label)).toEqual([
      ...HALL_EXPECTED.portalLabels,
    ]);
    expect(scenes.corridor.portals?.map((portal) => portal.label)).toEqual([
      ...CORRIDOR_EXPECTED.portalLabels,
    ]);
    expect(scenes.east.portals?.map((portal) => portal.label)).toEqual([
      ...EAST_EXPECTED.portalLabels,
    ]);
    expect(scenes.hall.portals).toMatchObject([
      { targetSceneId: SCENE_IDS.corridor, x: 23, y: 5.5 },
      { targetSceneId: SCENE_IDS.east, x: 23, y: 13.5 },
    ]);
    expect(scenes.corridor.portals).toMatchObject([
      { targetSceneId: SCENE_IDS.hall, x: 0.5, y: 6 },
      { targetSceneId: SCENE_IDS.east, x: 8.5, y: 11.5 },
    ]);
    expect(scenes.east.portals).toMatchObject([
      { targetSceneId: SCENE_IDS.corridor, x: 8.5, y: 1 },
      { targetSceneId: SCENE_IDS.hall, x: 0.5, y: 1.5 },
    ]);
    // Ведение использует ту же локацию: порталы зала совпадают с ТВ-сидом.
    expect(runHall.portals).toEqual(scenes.hall.portals);

    const inLocation = [scenes.hall, scenes.corridor, scenes.east];
    for (const scene of inLocation) {
      for (const portal of scene.portals ?? []) {
        expect(half(portal.x) && half(portal.y), `портал ${portal.id}`).toBe(
          true,
        );
        const target = inLocation.find(
          (candidate) => candidate.id === portal.targetSceneId,
        );
        expect(target?.locationId, `цель ${portal.targetSceneId}`).toBe(
          LOCATION_ID,
        );
      }
    }
    // Порталы — только у сцен локации; одиночные сцены их не имеют.
    expect(scenes.bridge.portals).toBeUndefined();
    expect(scenes.camp.portals).toBeUndefined();
  });
});
