import { afterEach, beforeEach, expect } from 'vitest';

import {
  createChapter,
  createLocation,
  createPartyScene,
  deleteChapter,
  deleteLocation,
  placeScene,
  reorderChapters,
  reorderLocations,
  updateChapter,
  updateLocation,
  type ChapterMutationResult,
  type ChaptersResult,
  type DeleteChapterResult,
  type DeleteLocationResult,
  type LayoutMutationOptions,
  type LocationMutationResult,
  type LocationsResult,
  type PartyChapterRecord,
  type PartyLocationRecord,
  type PartyRecordV1,
  type PlaceSceneResult,
} from '@/lib/parties';
import type { SceneRecord } from '@/lib/scene';

import { removeDir, useTempDataDir } from './data-dir';
import {
  expectSceneError,
  newSceneParty,
  reloadParty,
  SCENE_TEST_NOW,
} from './party-scenes';

/**
 * ─── LANDMARK: LAYOUT SERVICE TEST KIT ────────────────────────────────────
 * Общая обвязка тестов сервиса раскладки: временный data-dir, стол мастера с
 * игроком, обёртки операций с фиксированным `nowMs`, ожидание ошибок и
 * типовые заготовки (глава → локация → сцены). Тесты остаются про сценарий,
 * а не про повторение `beforeEach` и аргументов `(party, actorUid, ...)`.
 *
 * `installLayoutTest()` сам вешает `beforeEach`/`afterEach`: вызывается один
 * раз на файл. Поля `party`/`gmUid`/`playerUid` — геттеры, их нельзя
 * деструктурировать на верхнем уровне: они заполняются в `beforeEach`.
 */

/** Фиксированное время операций раскладки; `addScene` пишет на секунду позже. */
export const LAYOUT_TEST_NOW = SCENE_TEST_NOW + 10_000;

/** Сцена 4×4 в клетках `m/1` — подходит локации с дефолтной сеткой и фоном. */
export const LAYOUT_GRID4 = {
  cols: 4,
  rows: 4,
  unit: 'm',
  size: 1,
} as const;

export interface LayoutTest {
  readonly dataDir: string;
  readonly gmUid: string;
  readonly playerUid: string;
  /** Запись стола на момент `beforeEach` (сервис всё равно перечитывает её). */
  readonly party: PartyRecordV1;
  fresh(): Promise<PartyRecordV1>;
  /** Ожидать `PartySceneError` с заданными статусом, причиной и `extra`. */
  fails(
    promise: Promise<unknown>,
    status: number,
    reason: string,
    extra?: Record<string, unknown>,
  ): Promise<void>;
  addChapter(name?: string): Promise<PartyChapterRecord>;
  addLocation(
    chapterId: string,
    name?: string,
    canvas?: { cols?: number; rows?: number },
  ): Promise<PartyLocationRecord>;
  addScene(name: string, extra?: Record<string, unknown>): Promise<SceneRecord>;
  /** Глава + локация + сцена в локации (дефолтные сетка и фон). */
  seedLayout(): Promise<{
    chapter: PartyChapterRecord;
    location: PartyLocationRecord;
    scene: SceneRecord;
    at: PartyRecordV1;
  }>;
  /** Глава + локация + две сцены 4×4 в ней: заготовка для apply/delete/place. */
  locatedScenes(): Promise<{
    chapter: PartyChapterRecord;
    location: PartyLocationRecord;
    a: SceneRecord;
    b: SceneRecord;
  }>;
  createChapter(
    input: unknown,
    options?: LayoutMutationOptions,
  ): Promise<ChapterMutationResult>;
  updateChapter(
    id: string,
    input: unknown,
    options?: LayoutMutationOptions,
  ): Promise<ChapterMutationResult>;
  deleteChapter(
    id: string,
    options?: LayoutMutationOptions,
  ): Promise<DeleteChapterResult>;
  reorderChapters(
    ids: unknown,
    options?: LayoutMutationOptions,
  ): Promise<ChaptersResult>;
  createLocation(
    input: unknown,
    options?: LayoutMutationOptions,
  ): Promise<LocationMutationResult>;
  updateLocation(
    id: string,
    input: unknown,
    options?: LayoutMutationOptions,
  ): Promise<LocationMutationResult>;
  deleteLocation(
    id: string,
    options?: LayoutMutationOptions,
  ): Promise<DeleteLocationResult>;
  reorderLocations(
    ids: unknown,
    options?: LayoutMutationOptions,
  ): Promise<LocationsResult>;
  placeScene(
    sceneId: string,
    target: unknown,
    options?: LayoutMutationOptions,
  ): Promise<PlaceSceneResult>;
}

export function installLayoutTest(): LayoutTest {
  const state = {
    dataDir: '',
    gmUid: '',
    playerUid: '',
    party: null as unknown as PartyRecordV1,
  };
  const now = LAYOUT_TEST_NOW;
  const withNow = (options: LayoutMutationOptions = {}) => ({
    nowMs: now,
    ...options,
  });
  const fresh = () => reloadParty(state.party.id);
  const fails = async (
    promise: Promise<unknown>,
    status: number,
    reason: string,
    extra?: Record<string, unknown>,
  ): Promise<void> => {
    expect(await expectSceneError(promise)).toMatchObject({
      status,
      reason,
      ...(extra ? { extra } : {}),
    });
  };
  const addChapter = async (name = 'Глава') =>
    (await createChapter(state.party, state.gmUid, { name }, { nowMs: now }))
      .chapter;
  const addLocation = async (
    chapterId: string,
    name = 'Зал',
    canvas: { cols?: number; rows?: number } = {},
  ) =>
    (
      await createLocation(
        state.party,
        state.gmUid,
        { chapterId, name, ...canvas },
        { nowMs: now },
      )
    ).location;
  const addScene = (name: string, extra: Record<string, unknown> = {}) =>
    createPartyScene(
      state.party,
      state.gmUid,
      { name, ...extra },
      { nowMs: now + 1000 },
    );
  const place = (
    sceneId: string,
    target: unknown,
    options?: LayoutMutationOptions,
  ) => placeScene(state.party, state.gmUid, sceneId, target, withNow(options));

  const seedLayout = async () => {
    const chapter = await addChapter('Глава');
    const location = await addLocation(chapter.id, 'Зал');
    const scene = await addScene('Сцена');
    await place(scene.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    return { chapter, location, scene, at: await fresh() };
  };

  const locatedScenes = async () => {
    const chapter = await addChapter();
    const location = await addLocation(chapter.id);
    const a = await addScene('A', { grid: LAYOUT_GRID4 });
    const b = await addScene('B', { grid: LAYOUT_GRID4 });
    await place(a.id, {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    });
    await place(b.id, {
      kind: 'location',
      locationId: location.id,
      x: 4,
      y: 0,
    });
    return { chapter, location, a, b };
  };

  const test: LayoutTest = {
    get dataDir() {
      return state.dataDir;
    },
    get gmUid() {
      return state.gmUid;
    },
    get playerUid() {
      return state.playerUid;
    },
    get party() {
      return state.party;
    },
    fresh,
    fails,
    addChapter,
    addLocation,
    addScene,
    seedLayout,
    locatedScenes,
    createChapter: (input, options) =>
      createChapter(state.party, state.gmUid, input, withNow(options)),
    updateChapter: (id, input, options) =>
      updateChapter(state.party, state.gmUid, id, input, withNow(options)),
    deleteChapter: (id, options) =>
      deleteChapter(state.party, state.gmUid, id, withNow(options)),
    reorderChapters: (ids, options) =>
      reorderChapters(state.party, state.gmUid, ids, withNow(options)),
    createLocation: (input, options) =>
      createLocation(state.party, state.gmUid, input, withNow(options)),
    updateLocation: (id, input, options) =>
      updateLocation(state.party, state.gmUid, id, input, withNow(options)),
    deleteLocation: (id, options) =>
      deleteLocation(state.party, state.gmUid, id, withNow(options)),
    reorderLocations: (ids, options) =>
      reorderLocations(state.party, state.gmUid, ids, withNow(options)),
    placeScene: (sceneId, target, options) =>
      placeScene(state.party, state.gmUid, sceneId, target, withNow(options)),
  };

  beforeEach(async () => {
    state.dataDir = useTempDataDir();
    const seeded = await newSceneParty();
    state.gmUid = seeded.gmUid;
    state.playerUid = seeded.playerUid;
    state.party = seeded.party;
  });
  afterEach(() => {
    removeDir(state.dataDir);
  });

  return test;
}
