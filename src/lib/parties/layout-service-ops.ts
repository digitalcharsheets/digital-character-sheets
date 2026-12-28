/**
 * ─── LANDMARK: PARTY LAYOUT OPERATIONS ────────────────────────────────────
 * Публичные операции раскладки: главы, локации, расстановка сцен и чтение
 * согласованной раскладки. Инфраструктура (разбор входа, проверка, лок,
 * компенсация) — в `layout-service-core.ts`; наружу модуль отдаётся через
 * `layout-service.ts`.
 */

import { PartySceneError, SCENE_LIMITS, type SceneRecord } from '@/lib/scene';
import {
  isChapterId,
  isLocationId,
  isSceneId,
  newChapterId,
  newLocationId,
} from '@/lib/storage/shared';

import {
  nextChapterOrder,
  nextLocationOrder,
  sortChapters,
  sortLocations,
  type PartyChapterRecord,
  type PartyLocationRecord,
} from './layout';
import {
  allocateId,
  assertCandidateLayout,
  assertOrderCovers,
  assertWriter,
  brokenReference,
  checkLayout,
  commitLayoutChange,
  conflict,
  invalidId,
  loadLocationState,
  movePlacementInLocation,
  notFound,
  parseBody,
  parseCreateLocationInput,
  parseIdArg,
  parseIdList,
  parseName,
  parseNonNegativeInteger,
  parsePlaceTarget,
  parseUpdateLocationInput,
  placeInLocations,
  readLayoutScenes,
  requirePlacedScene,
  sceneWithParent,
  stripIncomingPortals,
  withLayoutLock,
  withoutPortals,
  writeTiming,
  type ChapterMutationResult,
  type ChaptersResult,
  type DeleteChapterResult,
  type DeleteLocationResult,
  type LayoutMutationOptions,
  type LocationMutationResult,
  type LocationsResult,
  type PartyLayoutView,
  type PlaceSceneResult,
  type SceneWrite,
} from './layout-service-core';
import type { PartyRecordV1 } from './record';
import { listSceneSummaries, type SceneSummaryEntry } from './scene-summaries';
import { assertGm, memberIdsOf } from './scenes-policy';
import { readScenes, sortBySceneOrder } from './scenes-store';
import { readPartyRecord } from './store';

// ─── ГЛАВЫ ─────────────────────────────────────────────────────────────────

/** Создать главу; `order` по умолчанию — в конец списка. */
export async function createChapter(
  party: PartyRecordV1,
  actorUid: string,
  input: unknown,
  options: LayoutMutationOptions = {},
): Promise<ChapterMutationResult> {
  assertWriter(party, actorUid);
  const body = parseBody(input, 'Chapter');
  const name = parseName(body.name, SCENE_LIMITS.chapterNameChars, 'name');
  const order =
    body.order === undefined
      ? undefined
      : parseNonNegativeInteger(body.order, 'order');

  return withLayoutLock(party, actorUid, options, async (current) => {
    const scenes = await readLayoutScenes(current);
    const { nowMs, now } = writeTiming(options);
    const chapter: PartyChapterRecord = {
      id: allocateId(current.chapters, newChapterId, 'chapter'),
      name,
      order: order ?? nextChapterOrder(current.chapters),
      createdAt: now,
      updatedAt: now,
    };
    const chapters = [...current.chapters, chapter];
    // Лимит 50 и прочие инварианты проверяет валидатор: отдельная
    // предпроверка разошлась бы с ним при изменении правил.
    assertCandidateLayout(chapters, current.locations, scenes);
    const updated = await commitLayoutChange(
      current.id,
      [],
      (fresh) => ({
        ...fresh,
        chapters: [...fresh.chapters, chapter],
        scenesRev: fresh.scenesRev + 1,
      }),
      nowMs,
    );
    return { chapter, scenesRev: updated.scenesRev };
  });
}

/** Переименовать главу; порядок и вложенность не меняются. */
export async function updateChapter(
  party: PartyRecordV1,
  actorUid: string,
  chapterId: string,
  input: unknown,
  options: LayoutMutationOptions = {},
): Promise<ChapterMutationResult> {
  assertWriter(party, actorUid);
  const id = parseIdArg(chapterId, isChapterId, 'chapter');
  const body = parseBody(input, 'Chapter update');
  const name = parseName(body.name, SCENE_LIMITS.chapterNameChars, 'name');

  return withLayoutLock(party, actorUid, options, async (current) => {
    const existing = current.chapters.find((chapter) => chapter.id === id);
    if (!existing) throw notFound('Chapter not found.', { chapterId: id });
    const scenes = await readLayoutScenes(current);
    const { nowMs, now } = writeTiming(options);
    const chapter: PartyChapterRecord = { ...existing, name, updatedAt: now };
    const chapters = current.chapters.map((item) =>
      item.id === id ? chapter : item,
    );
    assertCandidateLayout(chapters, current.locations, scenes);
    const updated = await commitLayoutChange(
      current.id,
      [],
      (fresh) => ({
        ...fresh,
        chapters: fresh.chapters.map((item) =>
          item.id === id ? chapter : item,
        ),
        scenesRev: fresh.scenesRev + 1,
      }),
      nowMs,
    );
    return { chapter, scenesRev: updated.scenesRev };
  });
}

/**
 * Сохранить ручной порядок глав: `ids` — все главы ровно один раз, `order`
 * становится индексом. `updatedAt` двигается только у глав, чей порядок
 * реально изменился.
 */
export async function reorderChapters(
  party: PartyRecordV1,
  actorUid: string,
  ids: unknown,
  options: LayoutMutationOptions = {},
): Promise<ChaptersResult> {
  assertWriter(party, actorUid);
  const order = parseIdList(
    ids,
    isChapterId,
    SCENE_LIMITS.chaptersPerParty,
    'chapter',
  );

  return withLayoutLock(party, actorUid, options, async (current) => {
    assertOrderCovers(order, current.chapters, 'chapter');
    const scenes = await readLayoutScenes(current);
    const { nowMs, now } = writeTiming(options);
    const position = new Map(order.map((id, index) => [id, index]));
    const chapters = current.chapters.map((chapter) => {
      const nextOrder = position.get(chapter.id) ?? chapter.order;
      return nextOrder === chapter.order
        ? chapter
        : { ...chapter, order: nextOrder, updatedAt: now };
    });
    assertCandidateLayout(chapters, current.locations, scenes);
    const updated = await commitLayoutChange(
      current.id,
      [],
      (fresh) => ({ ...fresh, chapters, scenesRev: fresh.scenesRev + 1 }),
      nowMs,
    );
    return {
      chapters: sortChapters(updated.chapters),
      scenesRev: updated.scenesRev,
    };
  });
}

/**
 * Удалить главу, только если она пуста: в ней нет локаций и одиночных сцен.
 * Сцены внутри локаций считаются занятостью локации, поэтому в `sceneIds`
 * попадают только одиночные; каскада нет — мастер сначала переносит или
 * удаляет содержимое сам.
 */
export async function deleteChapter(
  party: PartyRecordV1,
  actorUid: string,
  chapterId: string,
  options: LayoutMutationOptions = {},
): Promise<DeleteChapterResult> {
  assertWriter(party, actorUid);
  const id = parseIdArg(chapterId, isChapterId, 'chapter');

  return withLayoutLock(party, actorUid, options, async (current) => {
    const existing = current.chapters.find((chapter) => chapter.id === id);
    if (!existing) throw notFound('Chapter not found.', { chapterId: id });
    const scenes = await readLayoutScenes(current);
    const locationIds = current.locations
      .filter((location) => location.chapterId === id)
      .map((location) => location.id);
    const sceneIds = scenes
      .filter((scene) => scene.chapterId === id)
      .map((scene) => scene.id);
    if (locationIds.length > 0 || sceneIds.length > 0) {
      throw new PartySceneError(
        409,
        'chapter_not_empty',
        'Chapter is not empty: move or delete its locations and standalone scenes first.',
        { locationIds, sceneIds },
      );
    }
    const chapters = current.chapters.filter((chapter) => chapter.id !== id);
    assertCandidateLayout(chapters, current.locations, scenes);
    const { nowMs } = writeTiming(options);
    const updated = await commitLayoutChange(
      current.id,
      [],
      (fresh) => ({
        ...fresh,
        chapters: fresh.chapters.filter((chapter) => chapter.id !== id),
        scenesRev: fresh.scenesRev + 1,
      }),
      nowMs,
    );
    return { scenesRev: updated.scenesRev };
  });
}

// ─── ЛОКАЦИИ ───────────────────────────────────────────────────────────────

/**
 * Создать локацию в существующей главе. Сетка и фон по умолчанию совпадают
 * с параметрами новой сцены (`DEFAULT_GRID.unit/size`, `DEFAULT_BACKGROUND`),
 * поэтому свежая сцена сразу подходит локации без конвертации. Холст по
 * умолчанию — 48×32 (`DEFAULT_LOCATION_CANVAS`), либо явные `cols`/`rows`.
 */
export async function createLocation(
  party: PartyRecordV1,
  actorUid: string,
  input: unknown,
  options: LayoutMutationOptions = {},
): Promise<LocationMutationResult> {
  assertWriter(party, actorUid);
  const parsed = parseCreateLocationInput(input);

  return withLayoutLock(party, actorUid, options, async (current) => {
    if (!current.chapters.some((chapter) => chapter.id === parsed.chapterId)) {
      throw notFound('Chapter not found.', {
        chapterId: parsed.chapterId,
      });
    }
    const scenes = await readLayoutScenes(current);
    const { nowMs, now } = writeTiming(options);
    const location: PartyLocationRecord = {
      id: allocateId(current.locations, newLocationId, 'location'),
      chapterId: parsed.chapterId,
      name: parsed.name,
      order: nextLocationOrder(current.locations),
      cols: parsed.cols,
      rows: parsed.rows,
      grid: parsed.grid,
      background: parsed.background,
      visibleToPlayers: parsed.visibleToPlayers,
      scenes: [],
      createdAt: now,
      updatedAt: now,
    };
    const locations = [...current.locations, location];
    assertCandidateLayout(current.chapters, locations, scenes);
    const updated = await commitLayoutChange(
      current.id,
      [],
      (fresh) => ({
        ...fresh,
        locations: [...fresh.locations, location],
        scenesRev: fresh.scenesRev + 1,
      }),
      nowMs,
    );
    return { location, scenesRev: updated.scenesRev };
  });
}

/**
 * Изменить локацию. `grid`/`background` принадлежат локации, а сцены обязаны
 * с ними совпадать: без `applyToScenes` смена при наличии сцен отклоняется
 * `layout_conflict` (`grid_mismatch`/`background_mismatch`), с ним — все
 * сцены локации синхронно получают новые `unit`/`size` и фон. `cols`/`rows`
 * сцены, `id`, родитель, примитивы, токены и инициатива сохраняются; `rev`
 * сцены растёт, `updatedAt` становится текущим. `scenes` в ответе есть
 * только при `applyToScenes: true`.
 *
 * Холст `cols`/`rows` меняется независимо от `grid`/`background` и не требует
 * `applyToScenes`: сцены не переписываются. Уменьшение холста, в который
 * перестала влезать размещённая сцена, отклоняется валидатором раскладки
 * (`409 layout_conflict`, `code: scene_out_of_canvas`).
 */
export async function updateLocation(
  party: PartyRecordV1,
  actorUid: string,
  locationId: string,
  input: unknown,
  options: LayoutMutationOptions = {},
): Promise<LocationMutationResult> {
  assertWriter(party, actorUid);
  const id = parseIdArg(locationId, isLocationId, 'location');
  const parsed = parseUpdateLocationInput(input);

  return withLayoutLock(party, actorUid, options, async (current) => {
    const {
      location: existing,
      scenes,
      sceneById,
      nowMs,
      now,
    } = await loadLocationState(current, id, options);
    const grid = parsed.grid ?? existing.grid;
    const background = parsed.background ?? existing.background;
    const name = parsed.name ?? existing.name;
    const cols = parsed.cols ?? existing.cols;
    const rows = parsed.rows ?? existing.rows;
    const gridChanged =
      grid.unit !== existing.grid.unit || grid.size !== existing.grid.size;
    const backgroundChanged = background !== existing.background;

    const placedScenes = existing.scenes.map((placement) =>
      requirePlacedScene(sceneById, placement.sceneId, existing.id),
    );
    // Явная проверка до сборки кандидата: понятная ошибка с локацией и
    // первой затронутой сценой вместо списка конфликтов валидатора.
    if (placedScenes.length > 0 && !parsed.applyToScenes) {
      const sceneId = placedScenes[0].id;
      if (gridChanged) {
        throw conflict(
          'grid_mismatch',
          `Location ${existing.id} grid changed while its scenes still use the old grid; pass applyToScenes to update them.`,
          { locationId: existing.id, sceneId },
        );
      }
      if (backgroundChanged) {
        throw conflict(
          'background_mismatch',
          `Location ${existing.id} background changed while its scenes still use the old background; pass applyToScenes to update them.`,
          { locationId: existing.id, sceneId },
        );
      }
    }

    const writes: SceneWrite[] = [];
    const updatedById = new Map<string, SceneRecord>();
    const nextPlacedScenes: SceneRecord[] = [];
    const apply = parsed.applyToScenes && (gridChanged || backgroundChanged);
    for (const previous of placedScenes) {
      let next = previous;
      if (apply) {
        next = {
          ...previous,
          grid: {
            cols: previous.grid.cols,
            rows: previous.grid.rows,
            unit: grid.unit,
            size: grid.size,
          },
          background,
          rev: previous.rev + 1,
          updatedAt: now,
        };
        writes.push({ previous, next });
        updatedById.set(previous.id, next);
      }
      nextPlacedScenes.push(next);
    }
    const nextScenes =
      writes.length === 0
        ? scenes
        : scenes.map((scene) => updatedById.get(scene.id) ?? scene);

    const location: PartyLocationRecord = {
      ...existing,
      name,
      cols,
      rows,
      grid,
      background,
      visibleToPlayers: parsed.visibleToPlayers ?? existing.visibleToPlayers,
      updatedAt: now,
    };
    const locations = current.locations.map((item) =>
      item.id === existing.id ? location : item,
    );
    assertCandidateLayout(current.chapters, locations, nextScenes);
    const updated = await commitLayoutChange(
      current.id,
      writes,
      (fresh) => ({
        ...fresh,
        locations: fresh.locations.map((item) =>
          item.id === existing.id ? location : item,
        ),
        scenesRev: fresh.scenesRev + 1,
      }),
      nowMs,
    );
    return {
      location,
      ...(parsed.applyToScenes ? { scenes: nextPlacedScenes } : {}),
      scenesRev: updated.scenesRev,
    };
  });
}

/** Сохранить ручной порядок локаций (глобальный список всех локаций стола). */
export async function reorderLocations(
  party: PartyRecordV1,
  actorUid: string,
  ids: unknown,
  options: LayoutMutationOptions = {},
): Promise<LocationsResult> {
  assertWriter(party, actorUid);
  const order = parseIdList(
    ids,
    isLocationId,
    SCENE_LIMITS.locationsPerParty,
    'location',
  );

  return withLayoutLock(party, actorUid, options, async (current) => {
    assertOrderCovers(order, current.locations, 'location');
    const scenes = await readLayoutScenes(current);
    const { nowMs, now } = writeTiming(options);
    const position = new Map(order.map((id, index) => [id, index]));
    const locations = current.locations.map((location) => {
      const nextOrder = position.get(location.id) ?? location.order;
      return nextOrder === location.order
        ? location
        : { ...location, order: nextOrder, updatedAt: now };
    });
    assertCandidateLayout(current.chapters, locations, scenes);
    const updated = await commitLayoutChange(
      current.id,
      [],
      (fresh) => ({ ...fresh, locations, scenesRev: fresh.scenesRev + 1 }),
      nowMs,
    );
    return {
      locations: sortLocations(updated.locations),
      scenesRev: updated.scenesRev,
    };
  });
}

/**
 * Удалить локацию, не удаляя её сцены: все сцены расстановки становятся
 * одиночными в главе локации (`locationId` снимается, `chapterId` ставится,
 * `rev+1`, свежий `updatedAt`). Позиции, `sceneOrder` и активная сцена не
 * меняются. Сначала пишутся сцены, затем `party.json`; сбой возвращает
 * сцены к исходному виду.
 */
export async function deleteLocation(
  party: PartyRecordV1,
  actorUid: string,
  locationId: string,
  options: LayoutMutationOptions = {},
): Promise<DeleteLocationResult> {
  assertWriter(party, actorUid);
  const id = parseIdArg(locationId, isLocationId, 'location');

  return withLayoutLock(party, actorUid, options, async (current) => {
    const {
      location: existing,
      scenes,
      sceneById,
      nowMs,
      now,
    } = await loadLocationState(current, id, options);
    const writes: SceneWrite[] = [];
    const updatedById = new Map<string, SceneRecord>();
    const detachedSceneIds: string[] = [];

    for (const placement of existing.scenes) {
      const previous = requirePlacedScene(
        sceneById,
        placement.sceneId,
        existing.id,
      );
      // Согласованность уже подтвердил валидатор; проверка защищает от
      // порчи между проверкой и обходом и не даёт «починить» чужого родителя.
      if (previous.locationId !== existing.id) {
        throw brokenReference({
          code: 'scene_parent_mismatch',
          message: `Scene ${previous.id} is placed in ${existing.id} but declares location ${previous.locationId ?? 'none'}.`,
          sceneId: previous.id,
          locationId: existing.id,
        });
      }
      const next: SceneRecord = {
        ...previous,
        chapterId: existing.chapterId,
        rev: previous.rev + 1,
        updatedAt: now,
      };
      delete next.locationId;
      // Вне локации порталы запрещены: у сцены-одиночки их быть не может,
      // а все цели остаются в удаляемой локации.
      delete next.portals;
      writes.push({ previous, next });
      updatedById.set(previous.id, next);
      detachedSceneIds.push(previous.id);
    }

    const nextScenes =
      writes.length === 0
        ? scenes
        : scenes.map((scene) => updatedById.get(scene.id) ?? scene);
    const locations = current.locations.filter(
      (location) => location.id !== existing.id,
    );
    assertCandidateLayout(current.chapters, locations, nextScenes);
    const updated = await commitLayoutChange(
      current.id,
      writes,
      (fresh) => ({
        ...fresh,
        locations: fresh.locations.filter(
          (location) => location.id !== existing.id,
        ),
        scenesRev: fresh.scenesRev + 1,
      }),
      nowMs,
    );
    return { scenesRev: updated.scenesRev, detachedSceneIds };
  });
}

// ─── РАССТАНОВКА СЦЕН ──────────────────────────────────────────────────────

/**
 * Поставить сцену в главу, локацию или оставить без родителя. Родитель ровно
 * один: при смене родителя файл сцены получает `rev+1` и свежий `updatedAt`,
 * а старая и новая локации — согласованную расстановку; при смене только
 * позиции внутри той же локации файл сцены не трогается.
 *
 * Сцена в локации обязана совпадать с её `grid.unit/size` и `background`;
 * несовпадение — `409 layout_conflict` без неявной конвертации (для неё есть
 * `updateLocation` с `applyToScenes`). Выход за холст (`scene_out_of_canvas`),
 * пересечение и лимит 20 сцен проверяет валидатор по итоговой расстановке.
 *
 * Если сцена уже в целевом родителе и позиции, операция — no-op: файлы не
 * пишутся, `scenesRev` и `rev` сцены не растут, возвращается текущая сцена и
 * актуальный `scenesRev` стола.
 *
 * Порталы: при уходе сцены из локации (в главу, без родителя или в другую
 * локацию) её собственные порталы и входящие порталы на неё из соседей по
 * старой локации снимаются в той же операции (`rev+1`, свежий `updatedAt` у
 * затронутых сцен); сбой записи откатывает все сцены. Перенос позиции внутри
 * той же локации порталы не трогает.
 */
export async function placeScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string,
  target: unknown,
  options: LayoutMutationOptions = {},
): Promise<PlaceSceneResult> {
  assertWriter(party, actorUid);
  if (!isSceneId(sceneId)) throw invalidId('scene');
  const parsedTarget = parsePlaceTarget(target);

  return withLayoutLock(party, actorUid, options, async (current) => {
    const scenes = await readLayoutScenes(current);
    const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
    const existing = sceneById.get(sceneId);
    if (!existing) throw notFound('Scene not found.', { sceneId });

    if (parsedTarget.kind === 'chapter') {
      if (
        !current.chapters.some(
          (chapter) => chapter.id === parsedTarget.chapterId,
        )
      ) {
        throw notFound('Chapter not found.', {
          chapterId: parsedTarget.chapterId,
        });
      }
      if (
        existing.chapterId === parsedTarget.chapterId &&
        existing.locationId === undefined
      ) {
        return { scene: existing, scenesRev: current.scenesRev };
      }
    } else if (parsedTarget.kind === 'location') {
      const location = current.locations.find(
        (item) => item.id === parsedTarget.locationId,
      );
      if (!location) {
        throw notFound('Location not found.', {
          locationId: parsedTarget.locationId,
        });
      }
      if (existing.locationId === location.id) {
        const placement = location.scenes.find(
          (item) => item.sceneId === sceneId,
        );
        if (!placement) {
          throw brokenReference({
            code: 'scene_parent_mismatch',
            message: `Scene ${sceneId} declares location ${location.id} but is not placed there.`,
            sceneId,
            locationId: location.id,
          });
        }
        if (placement.x === parsedTarget.x && placement.y === parsedTarget.y) {
          return { scene: existing, scenesRev: current.scenesRev };
        }
      }
      if (
        existing.grid.unit !== location.grid.unit ||
        existing.grid.size !== location.grid.size
      ) {
        throw conflict(
          'grid_mismatch',
          `Scene ${sceneId} grid does not match location ${location.id}.`,
          { sceneId, locationId: location.id },
        );
      }
      if (existing.background !== location.background) {
        throw conflict(
          'background_mismatch',
          `Scene ${sceneId} background does not match location ${location.id}.`,
          { sceneId, locationId: location.id },
        );
      }
    } else if (
      existing.chapterId === undefined &&
      existing.locationId === undefined
    ) {
      return { scene: existing, scenesRev: current.scenesRev };
    }

    const { nowMs, now } = writeTiming(options);
    const staysInSameLocation =
      parsedTarget.kind === 'location' &&
      existing.locationId === parsedTarget.locationId;
    // Позиция внутри той же локации — правка `party.json`, а не сцены: файл
    // сцены и её `rev` не трогаем, иначе редактор карты получал бы ложный
    // конфликт версий от перетаскивания в обзоре.
    // Уход из локации (в главу, без родителя или в другую локацию) уносит
    // порталы сцены: цели остались в старой локации. Позиция внутри той же
    // локации порталы сохраняет.
    const nextScene: SceneRecord = staysInSameLocation
      ? existing
      : withoutPortals(
          sceneWithParent(
            existing,
            now,
            parsedTarget.kind === 'chapter'
              ? { chapterId: parsedTarget.chapterId }
              : parsedTarget.kind === 'location'
                ? { locationId: parsedTarget.locationId }
                : {},
          ),
        );
    const movedScenes = staysInSameLocation
      ? scenes
      : scenes.map((scene) => (scene.id === sceneId ? nextScene : scene));
    // Входящие порталы на перемещённую сцену из соседей по старой локации
    // снимаются той же операцией: иначе сохранённая раскладка стала бы
    // битой (`portal_target_mismatch`/`portal_target_unknown`).
    const cleaned = staysInSameLocation
      ? { scenes: movedScenes, writes: [] as SceneWrite[] }
      : stripIncomingPortals(movedScenes, sceneId, now);
    const nextScenes = cleaned.scenes;
    const nextLocations = staysInSameLocation
      ? movePlacementInLocation(
          current.locations,
          sceneId,
          parsedTarget.locationId,
          { x: parsedTarget.x, y: parsedTarget.y },
          now,
        )
      : placeInLocations(current.locations, sceneId, parsedTarget, now);
    assertCandidateLayout(current.chapters, nextLocations, nextScenes);
    const writes: SceneWrite[] = staysInSameLocation
      ? []
      : [{ previous: existing, next: nextScene }, ...cleaned.writes];
    const updated = await commitLayoutChange(
      current.id,
      writes,
      (fresh) => ({
        ...fresh,
        locations: nextLocations,
        scenesRev: fresh.scenesRev + 1,
      }),
      nowMs,
    );
    return { scene: nextScene, scenesRev: updated.scenesRev };
  });
}

// ─── ЧТЕНИЕ РАСКЛАДКИ ──────────────────────────────────────────────────────

/** Свежая запись стола вместе с согласованной раскладкой из одного чтения. */
export interface PartyLayoutSnapshot {
  party: PartyRecordV1;
  layout: PartyLayoutView;
}

/**
 * Согласованная раскладка для ГМ-UI и API: главы и локации в ручном порядке,
 * сцены в `sceneOrder`, все сцены целиком. Любая проблема валидатора —
 * `409 broken_reference` с кодом и ссылками: клиент не должен получить
 * частично собранную локацию или пропущенную сцену. Чтение разрешено и для
 * архивного стола, но только мастеру.
 *
 * Возвращает и прочитанную запись стола: список сцен берёт из неё
 * `activeSceneId`/`scenesRev`, не читая `party.json` повторно.
 */
export async function getPartyLayoutSnapshot(
  party: PartyRecordV1,
  actorUid: string,
): Promise<PartyLayoutSnapshot> {
  assertGm(party, actorUid);
  const current = await readPartyRecord(party.id);
  if (!current) throw notFound('Party not found.');
  assertGm(current, actorUid);
  const scenes = await readScenes(current.id, memberIdsOf(current));
  const problem = checkLayout(current.chapters, current.locations, scenes);
  if (problem) throw brokenReference(problem);
  return {
    party: current,
    layout: {
      chapters: sortChapters(current.chapters),
      locations: sortLocations(current.locations),
      scenes: sortBySceneOrder(scenes, current.sceneOrder),
    },
  };
}

/**
 * Согласованная раскладка в лёгких сводках: тот же контракт ошибок и
 * сортировки, что у `getPartyLayoutSnapshot`, но сцены берутся из кэша сводок
 * по подписям файлов. Нужна списку сцен мастера, которому полные сцены не
 * отдаются; мутации и чтение отдельной сцены по-прежнему идут через полные
 * записи.
 */
export interface PartySceneSummarySnapshot {
  party: PartyRecordV1;
  chapters: PartyChapterRecord[];
  locations: PartyLocationRecord[];
  scenes: SceneSummaryEntry[];
}

export async function getPartySceneSummarySnapshot(
  party: PartyRecordV1,
  actorUid: string,
): Promise<PartySceneSummarySnapshot> {
  assertGm(party, actorUid);
  const current = await readPartyRecord(party.id);
  if (!current) throw notFound('Party not found.');
  assertGm(current, actorUid);
  const scenes = await listSceneSummaries(current.id, memberIdsOf(current));
  const problem = checkLayout(current.chapters, current.locations, scenes);
  if (problem) throw brokenReference(problem);
  return {
    party: current,
    chapters: sortChapters(current.chapters),
    locations: sortLocations(current.locations),
    scenes: sortBySceneOrder(scenes, current.sceneOrder),
  };
}

/** Публичное чтение раскладки без записи стола. */
export async function getPartyLayout(
  party: PartyRecordV1,
  actorUid: string,
): Promise<PartyLayoutView> {
  return (await getPartyLayoutSnapshot(party, actorUid)).layout;
}
