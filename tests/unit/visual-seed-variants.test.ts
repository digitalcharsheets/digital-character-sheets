import { describe, expect, it } from 'vitest';

import { parseSceneValue, type SceneRecord } from '@/lib/scene';

import {
  BRIDGE_EXPECTED,
  BRIDGE_TOKEN_IDS as BT,
  buildBridgeOverCanyon,
  buildCampByTheRiver,
  buildCollapsedCorridor,
  buildEastChamber,
  buildHallOfTheDrowned,
  CAMP_EXPECTED,
  CORRIDOR_EXPECTED,
  EAST_EXPECTED,
  FLOODED_CRYPT_NAME,
  HALL_INITIATIVE_SEED,
  HALL_TOKEN_POSES,
} from '@tests/support/visual-seed-scenes';

/**
 * ─── LANDMARK: VISUAL SEED VARIANTS ───────────────────────────────────────
 * Один и тот же набор сцен собирается в двух вариантах: ТВ/обзор (`display`)
 * и экран ведения (`run`). Различия — только привязка токенов к листам и
 * ручные HP; геометрия, порталы и подписи обязаны совпадать. Здесь же —
 * контракт сброса зала в сценарии ведения (`HALL_TOKEN_POSES`,
 * `HALL_INITIATIVE_SEED`) и ожидания, которые спеки берут из данных.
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

function parseStrict(scene: SceneRecord): SceneRecord {
  return parseSceneValue(scene, new Set([PC.memberId]), true);
}

function buildDisplayScenes() {
  return {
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
  };
}

function buildRunScenes() {
  return {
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
  };
}

describe('visual-сиды: варианты ТВ/ведение и контракт сброса', () => {
  it('ТВ связывает PC/NPC с листами, ведение оставляет ручные HP', () => {
    const display = buildDisplayScenes();
    const run = buildRunScenes();

    // ТВ: у Bridge связаны PC, Harpy A и скрытый Shaman; у врагов и НПС
    // (Guide, Scout) ручные HP; скрытый шаман в инициативу не входит
    // (доступен в «Добавить»).
    const bridge = parseStrict(display.bridge);
    expect(
      bridge.tokens
        .filter((token) => token.characterId)
        .map((token) => token.label),
    ).toEqual(['Mira Voss', 'Harpy A', 'Shaman']);
    expect(
      bridge.tokens
        .filter((token) => token.manualVitals)
        .map((token) => token.label),
    ).toEqual(['Harpy B', 'Harpy C', 'Guide', 'Scout']);
    expect(
      bridge.initiative?.entries.map((entry) => entry.tokenId),
    ).not.toContain(BT.shaman);
    expect(bridge.initiative?.entries).toHaveLength(
      BRIDGE_EXPECTED.initiativeCount,
    );

    // ТВ-зал: к NPC-листу привязан только скрытый Shaman; у стражи и
    // проводника ручные HP.
    const displayHall = parseStrict(display.hall);
    expect(
      displayHall.tokens
        .filter((token) => token.characterId === NPC_CHARACTER)
        .map((token) => token.label),
    ).toEqual(['Shaman']);
    expect(
      displayHall.tokens.find((token) => token.label === 'Guide')?.manualVitals,
    ).toEqual({ current: 7, max: 10 });
    expect(
      displayHall.tokens.find((token) => token.label === 'Drowned guard')
        ?.manualVitals,
    ).toEqual({ current: 9, max: 18 });
    expect(
      displayHall.tokens.find((token) => token.label === 'Drowned sentinel')
        ?.manualVitals,
    ).toEqual({ current: 14, max: 20 });
    // В обзоре локации виден и видимый страж восточного зала, и скрытый
    // послушник (маркер скрытых рисует GM-превью, не ТВ).
    expect(
      parseStrict(display.east).tokens.map((token) => token.label),
    ).toEqual([...EAST_EXPECTED.tokenLabels]);

    // Ведение: Shaman без листа и с ручными HP; восточный зал пуст.
    const runHall = parseStrict(run.hall);
    expect(
      runHall.tokens
        .filter((token) => token.characterId)
        .map((token) => token.label),
    ).toEqual(['Mira Voss']);
    expect(
      runHall.tokens.find((token) => token.label === 'Shaman')?.manualVitals,
    ).toEqual({ current: 12, max: 30 });
    expect(parseStrict(run.east).tokens).toEqual([]);
    // Коридор в обоих вариантах: видимый враг и скрытый послушник.
    expect(
      parseStrict(run.corridor).tokens.map((token) => token.label),
    ).toEqual([...CORRIDOR_EXPECTED.tokenLabels]);
    expect(parseStrict(run.camp).chapterId).toBe(CHAPTER_ID);
    expect(display.camp.chapterId).toBeUndefined();
    expect(parseStrict(display.camp).visibleToPlayers).toBe(false);
    expect(FLOODED_CRYPT_NAME).toBe('Flooded crypt');
  });

  it('позы и инициатива зала совпадают с контрактом сброса в ведении', () => {
    const runHall = parseStrict(buildRunScenes().hall);
    for (const pose of HALL_TOKEN_POSES) {
      const token = runHall.tokens.find((item) => item.label === pose.label);
      expect(token, `зал: токен ${pose.label}`).toBeDefined();
      expect(token).toMatchObject({
        x: pose.x,
        y: pose.y,
        visible: pose.visible,
      });
      expect(token?.manualVitals ?? null, `зал: HP ${pose.label}`).toEqual(
        pose.hp === null ? null : { current: pose.hp[0], max: pose.hp[1] },
      );
    }
    const tokenId = (label: string) =>
      runHall.tokens.find((token) => token.label === label)!.id;
    expect(runHall.initiative).toMatchObject({
      enabled: true,
      round: HALL_INITIATIVE_SEED.round,
      turnTokenId: tokenId(HALL_INITIATIVE_SEED.turnLabel),
      entries: HALL_INITIATIVE_SEED.entries.map((entry) => ({
        tokenId: tokenId(entry.label),
        value: entry.value,
      })),
    });
  });

  it('ожидания спеков выводятся из данных, а не дублируют числа', () => {
    const display = buildDisplayScenes();
    const bridge = parseStrict(display.bridge);
    const camp = parseStrict(display.camp);
    expect(BRIDGE_EXPECTED.cardMeta).toBe(
      `${bridge.primitives.length} shapes · ${bridge.tokens.filter((token) => token.visible).length} tokens`,
    );
    expect(BRIDGE_EXPECTED.hpRingCount).toBe(
      bridge.tokens.filter((token) => token.visible && token.showHp).length,
    );
    expect(CAMP_EXPECTED.tokenLabels).toEqual(
      camp.tokens.map((token) => token.label),
    );
    expect(
      camp.tokens.filter((token) => !token.visible).map((token) => token.label),
    ).toEqual([CAMP_EXPECTED.hiddenTokenLabel]);
    // Скрытых токенов по одному на сцену: ровно их спеки и исключают.
    for (const scene of [
      bridge,
      parseStrict(display.hall),
      parseStrict(display.corridor),
      parseStrict(display.east),
      camp,
    ]) {
      expect(
        scene.tokens.filter((token) => !token.visible),
        `${scene.name}: скрытые`,
      ).toHaveLength(1);
    }
  });

  it('все пять демо-сцен несут soft в обоих вариантах сида', () => {
    const display = buildDisplayScenes();
    const run = buildRunScenes();
    for (const [key, scene] of Object.entries({ ...display, ...run })) {
      expect(scene.texture, key).toBe('soft');
    }
    // Bridge-остров добавлен новым floor-эллипсом: карточка считает 24 фигуры.
    expect(BRIDGE_EXPECTED.cardMeta).toBe('24 shapes · 6 tokens');
  });

  it('сборщики детерминированы: тот же вход даёт тот же JSON', () => {
    expect(JSON.stringify(buildDisplayScenes())).toBe(
      JSON.stringify(buildDisplayScenes()),
    );
    expect(JSON.stringify(buildRunScenes())).toBe(
      JSON.stringify(buildRunScenes()),
    );
    // Зал ведения и зал ТВ отличаются только привязкой NPC и ручными HP.
    const display = buildDisplayScenes().hall;
    const run = buildRunScenes().hall;
    expect(display.primitives).toEqual(run.primitives);
    expect(display.portals).toEqual(run.portals);
    expect(display.initiative).toEqual(run.initiative);
  });
});
