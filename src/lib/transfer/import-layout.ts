import { logFailure } from '@/lib/log';
import {
  createChapter,
  createLocation,
  createPartyScene,
  getPartyScene,
  placeScene,
  setPartyActiveScene,
  updatePartyScene,
  type PartyRecordV1,
} from '@/lib/parties';
import {
  SCENE_SCHEMA_VERSION,
  upgradeSceneV5,
  upgradeSceneV6,
  upgradeSceneV7,
  upgradeSceneV8,
  upgradeSceneV9,
  upgradeSceneV10,
  upgradeSceneV11,
  type ScenePortal,
  type SceneRecord,
  type SceneTexture,
  type SceneToken,
} from '@/lib/scene';
import { newPortalId } from '@/lib/storage/shared';

import type {
  PortableChapter,
  PortableLocation,
  PortableScene,
} from '../portable-table';
import { normalizeImportedGeometry } from './import-geometry';
import type { ImportWarning } from './import-service';

/**
 * ─── LANDMARK: IMPORT LAYOUT ───────────────────────────────────────────────
 * Восстановление глав, локаций и расстановки переносимого стола. Формат уже
 * проверен (`portable-parse.ts`): ссылки существуют, индексы сцен в границах,
 * дублей нет. Здесь — только создание данных через сервис раскладки:
 *
 *   1. главы в порядке `order` (плотный порядок 0..n-1 в порядке файла);
 *   2. локации в порядке `order` с их холстом `cols`/`rows`; локация без
 *      главы не создаётся;
 *   3. сцены в порядке `scenes`: сцена локации создаётся с сеткой, фоном и
 *      `texture` локации/сцены (конфликт в файле не размещается — сцена
 *      остаётся одиночной), геометрия старого бэкапа нормализуется к сетке
 *      0.5 перед PATCH (`import-geometry`), содержимое сцен 5.0–5.3 (v5)
 *      поднимается до v11 цепочкой `upgradeSceneV5`, 5.4 (v6) —
 *      `upgradeSceneV6`, 5.5 (v7) — `upgradeSceneV7`, 5.6 (v8) —
 *      `upgradeSceneV8` (все старые сцены получают `texture: 'off'`, `matrix`
 *      сохраняется только у 5.6), 5.7 (v9) — тождественным
 *      `upgradeSceneV9` (с `matrix` и `texture`, токены без групп), 5.8 (v10)
 *      — тождественным `upgradeSceneV10` (с `matrix`, `texture` и группами
 *      токенов, без `width` у новых фигур); сцены 5.9 (v11) пишутся как есть
 *      (с `matrix`, `texture`, группами токенов и `width` всех фигур), затем
 *      `placeScene` ставит сцену в главу/локацию;
 *   4. порталы 5.2 — после расстановки сцен: цель задана индексом, поэтому
 *      новые id целей уже известны. Порталы ставятся только между сценами
 *      одной локации; конфликт (сцена/цель не размещены, сбой PATCH) даёт
 *      warning `portal_restore_failed`, но сцены не теряются;
 *   5. активная сцена — по исходному индексу в `scenes`, а не по позиции
 *      среди успешно созданных: сбой одной сцены не должен переключать экран
 *      на соседнюю.
 *
 * Импорт не транзакционный: сбой главы/локации/сцены даёт warning и не роняет
 * остальные сущности. Сцена, которую не удалось разместить, остаётся
 * созданной: потерять её содержимое хуже, чем оставить без родителя.
 */

export interface RestoreLayoutInput {
  party: PartyRecordV1;
  actorUid: string;
  scenes: PortableScene[] | undefined;
  chapters: PortableChapter[];
  locations: PortableLocation[];
  activeSceneIndex: number | undefined;
  idMap: Map<string, string>;
  warnings: ImportWarning[];
  /**
   * Версия формата из конверта. 5.9 пишет сцены v11 и переносится как есть
   * (включая `matrix`, `texture`, группы токенов и `width` всех фигур);
   * 5.8 несёт v10 (`upgradeSceneV10` → v11, группы токенов сохраняются,
   * `width` у новых фигур даёт `invalid_table` на разборе), 5.7 — v9
   * (`upgradeSceneV9` → v11, токены без групп), 5.6 — v8 (`upgradeSceneV8` →
   * v11 с `texture: 'off'`), 5.5 — v7 (`upgradeSceneV7`), 5.4 — v6
   * (`upgradeSceneV6`), 5.0–5.3 — v5 (цепочка v5→v11). Без версии файл
   * считается текущим (v11).
   */
  formatVersion?: string;
}

/**
 * Схема содержимого сцены по версии формата: 5.0–5.3 → v5, 5.4 → v6,
 * 5.5 → v7, 5.6 → v8, 5.7 → v9, 5.8 → v10, 5.9+ → v11.
 */
type SceneContentSchema = 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

function sceneContentSchema(
  formatVersion: string | undefined,
): SceneContentSchema {
  if (formatVersion === undefined) return 12;
  const [majorPart, minorPart] = formatVersion.split('.');
  const major = Number.parseInt(majorPart ?? '', 10);
  const minor = Number.parseInt(minorPart ?? '0', 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return 12;
  if (major < 5) return 5;
  if (major > 5) return 12;
  if (minor <= 3) return 5;
  if (minor === 4) return 6;
  if (minor === 5) return 7;
  if (minor === 6) return 8;
  if (minor === 7) return 9;
  if (minor === 8) return 10;
  if (minor <= 10) return 11;
  return 12;
}

/** 5.0–5.8: содержимое сцен старше v11 и требует ленивого апгрейда. */
function isLegacySceneFormat(formatVersion: string | undefined): boolean {
  return sceneContentSchema(formatVersion) !== SCENE_SCHEMA_VERSION;
}

interface RestoredLocation {
  id: string;
  chapterId: string;
}

function sortByOrder<T extends { order: number }>(items: readonly T[]): T[] {
  // Сортировка стабильна: при равном `order` сохраняется порядок массива.
  return items
    .map((item, index) => ({ item, index }))
    .sort(
      (left, right) =>
        left.item.order - right.item.order || left.index - right.index,
    )
    .map(({ item }) => item);
}

/** Токены без `memberId`; `characterId` мапится на новый лист, если он в импорте. */
function portableTokens(
  scene: PortableScene,
  idMap: Map<string, string>,
): SceneToken[] {
  return scene.tokens.map((token) => {
    const { memberId: _unused, ...rest } = token as SceneToken;
    const mapped = token.characterId ? idMap.get(token.characterId) : undefined;
    if (mapped !== undefined) return { ...rest, characterId: mapped };
    const { characterId: _dropped, ...withoutLink } = rest;
    return withoutLink;
  });
}

async function restoreSceneContent(
  party: PartyRecordV1,
  actorUid: string,
  scene: PortableScene,
  idMap: Map<string, string>,
  formatVersion: string | undefined,
): Promise<SceneRecord> {
  const record = await createPartyScene(party, actorUid, {
    name: scene.name,
    grid: scene.grid,
    background: scene.background,
    texture: scene.texture,
  });
  // Старый бэкап мог сохранить координаты вне шага 0.5: строгий PATCH
  // отклонил бы такую сцену целиком, поэтому нормализуем только её контент.
  const geometry = normalizeImportedGeometry(
    scene.grid,
    scene.primitives,
    portableTokens(scene, idMap),
  );
  let primitives = geometry.primitives;
  let tokens = geometry.tokens;
  let initiative = scene.initiative;
  let visibleToPlayers = scene.visibleToPlayers;
  // 5.7–5.9 несут texture как есть; у старых форматов её не было — апгрейд
  // выставляет `off` (MIGRATED_TEXTURE), поэтому `texture` берём из результата.
  let texture: SceneTexture = scene.texture;
  if (isLegacySceneFormat(formatVersion)) {
    const contentSchema = sceneContentSchema(formatVersion);
    // 5.0–5.3 несли сцены v5, 5.4 — v6, 5.5 — v7, 5.6 — v8, 5.7 — v9,
    // 5.8 — v10: до строгого PATCH v11 содержимое проходит тот же апгрейд,
    // что и ленивое чтение с диска. Синтезируем полную запись нужной схемы
    // из уже снапнутого контента; серверные поля (id/rev/время) нужны только
    // для разбора и в PATCH не уходят. `texture` в v8-входе запрещена (её
    // выставит сам апгрейд), а v9/v10-входу она нужна — переносим её из
    // файла.
    const snapshot = {
      id: record.id,
      name: scene.name,
      grid: scene.grid,
      background: scene.background,
      primitives: geometry.primitives,
      tokens: geometry.tokens,
      visibleToPlayers: scene.visibleToPlayers,
      ...(scene.initiative === undefined
        ? {}
        : { initiative: scene.initiative }),
      rev: record.rev,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
    const upgraded =
      contentSchema === 11
        ? upgradeSceneV11({
            ...snapshot,
            v: 11,
            texture: scene.texture,
          })
        : contentSchema === 10
          ? // 5.8: v10-сцена с `matrix`, `texture` и группами токенов;
            // апгрейд тождественный, но проверяет v10-поля строго (width у
            // новых фигур в v10 не существовал).
            upgradeSceneV10({ ...snapshot, v: 10, texture: scene.texture })
          : contentSchema === 9
            ? // 5.7: v9-сцена с `matrix`, `texture` и без групп токенов;
              // апгрейд тождественный, но проверяет v9-поля строго.
              upgradeSceneV9({ ...snapshot, v: 9, texture: scene.texture })
            : contentSchema === 8
              ? // 5.6: v8-сцена с `matrix`; локальную геометрию с активной матрицей
                // import-geometry не снапит, поэтому разбор строгий.
                upgradeSceneV8({ ...snapshot, v: 8 })
              : contentSchema === 7
                ? // 5.5: v7-сцена без `matrix`; локальную геометрию уже снапнул
                  // import-geometry (arc/path точные), поэтому разбор строгий.
                  upgradeSceneV7({ ...snapshot, v: 7 })
                : contentSchema === 6
                  ? upgradeSceneV6({ ...snapshot, v: 6 })
                  : upgradeSceneV5({ ...snapshot, v: 5 });
    if (!upgraded) {
      throw new Error(
        `legacy scene content is not a valid v${contentSchema} scene`,
      );
    }
    primitives = upgraded.primitives;
    tokens = upgraded.tokens;
    initiative = upgraded.initiative;
    visibleToPlayers = upgraded.visibleToPlayers;
    texture = upgraded.texture;
  }
  await updatePartyScene(
    party,
    actorUid,
    record.id,
    {
      primitives,
      tokens,
      visibleToPlayers,
      texture,
      ...(initiative === undefined ? {} : { initiative }),
    },
    record.rev,
  );
  return record;
}

/**
 * Создать главы/локации и сцены, затем расставить сцены. Fail-soft: каждая
 * ошибка остаётся в `warnings` с кодом и параметрами, а не отменяет импорт
 * остальных сущностей.
 */
export async function restoreTableLayout(
  input: RestoreLayoutInput,
): Promise<void> {
  const {
    party,
    actorUid,
    chapters,
    locations,
    scenes,
    activeSceneIndex,
    idMap,
    warnings,
    formatVersion,
  } = input;
  const tableName = party.name;
  if (
    chapters.length === 0 &&
    locations.length === 0 &&
    (!scenes || scenes.length === 0)
  ) {
    return;
  }

  // 1. Главы: порядок — `order` файла; плотные номера 0..n-1 выдаёт сервис,
  // поэтому повторный экспорт сохраняет тот же ручной порядок.
  const chapterIdByRef = new Map<string, string>();
  for (const chapter of sortByOrder(chapters)) {
    try {
      const created = await createChapter(party, actorUid, {
        name: chapter.name,
      });
      chapterIdByRef.set(chapter.ref, created.chapter.id);
    } catch (error) {
      warnings.push({
        code: 'chapter_restore_failed',
        params: { table: tableName, title: chapter.name },
      });
      logFailure('import.chapter_restore.failed', error, {
        table: tableName,
        title: chapter.name,
      });
    }
  }

  // 2. Локации: без своей главы локация не создаётся, её сцены останутся
  // одиночными (в главе, если глава есть, иначе без родителя).
  const restoredLocations = new Map<string, RestoredLocation>();
  for (const location of sortByOrder(locations)) {
    const chapterId = chapterIdByRef.get(location.chapterRef);
    if (!chapterId) {
      warnings.push({
        code: 'location_restore_failed',
        params: { table: tableName, title: location.name },
      });
      continue;
    }
    try {
      const created = await createLocation(party, actorUid, {
        chapterId,
        name: location.name,
        cols: location.cols,
        rows: location.rows,
        grid: { unit: location.grid.unit, size: location.grid.size },
        background: location.background,
        visibleToPlayers: location.visibleToPlayers === true,
      });
      restoredLocations.set(location.ref, {
        id: created.location.id,
        chapterId,
      });
    } catch (error) {
      warnings.push({
        code: 'location_restore_failed',
        params: { table: tableName, title: location.name },
      });
      logFailure('import.location_restore.failed', error, {
        table: tableName,
        title: location.name,
      });
    }
  }

  // 3. Сцены и расстановка. Индекс сцены в файле — ключ к её месту в
  // локации и к активной сцене.
  const placementBySceneIndex = new Map<
    number,
    { location: PortableLocation; x: number; y: number }
  >();
  for (const location of locations) {
    for (const placement of location.scenes) {
      placementBySceneIndex.set(placement.sceneIndex, {
        location,
        x: placement.x,
        y: placement.y,
      });
    }
  }

  const createdByIndex = new Map<number, SceneRecord>();
  /** Индекс сцены → созданная локация: только для реально размещённых сцен. */
  const placedLocationByIndex = new Map<number, string>();
  const list = scenes ?? [];
  for (let index = 0; index < list.length; index += 1) {
    const scene = list[index];
    const placement = placementBySceneIndex.get(index);
    const location = placement?.location;
    const restoredLocation = location
      ? restoredLocations.get(location.ref)
      : undefined;
    // Разместить сцену в локации можно, только если локация создана и
    // параметры сцены совпадают с её общей сеткой и фоном. Иначе сцену
    // создаём с её собственными параметрами и оставляем одиночной.
    const fitsLocation =
      location !== undefined &&
      restoredLocation !== undefined &&
      scene.grid.unit === location.grid.unit &&
      scene.grid.size === location.grid.size &&
      scene.background === location.background;

    let record: SceneRecord;
    try {
      record = await restoreSceneContent(
        party,
        actorUid,
        {
          ...scene,
          ...(fitsLocation
            ? {
                grid: {
                  cols: scene.grid.cols,
                  rows: scene.grid.rows,
                  unit: location!.grid.unit,
                  size: location!.grid.size,
                },
                background: location!.background,
              }
            : {}),
        },
        idMap,
        formatVersion,
      );
    } catch (error) {
      warnings.push({
        code: 'scene_restore_failed',
        params: { table: tableName, scene: scene.name },
      });
      logFailure('import.scene_restore.failed', error, {
        scene: scene.name,
        table: tableName,
      });
      continue;
    }
    createdByIndex.set(index, record);

    const fallbackChapterId = location
      ? chapterIdByRef.get(location.chapterRef)
      : undefined;
    const tryPlaceInChapter = async (
      chapterId: string | undefined,
    ): Promise<void> => {
      if (!chapterId) return;
      try {
        await placeScene(party, actorUid, record.id, {
          kind: 'chapter',
          chapterId,
        });
      } catch (error) {
        warnings.push({
          code: 'scene_place_failed',
          params: { table: tableName, scene: scene.name },
        });
        logFailure('import.scene_chapter_place.failed', error, {
          scene: scene.name,
          table: tableName,
        });
      }
    };

    if (location) {
      if (fitsLocation && restoredLocation) {
        try {
          await placeScene(party, actorUid, record.id, {
            kind: 'location',
            locationId: restoredLocation.id,
            x: placement!.x,
            y: placement!.y,
          });
          placedLocationByIndex.set(index, restoredLocation.id);
          continue;
        } catch (error) {
          warnings.push({
            code: 'location_scene_skipped',
            params: {
              table: tableName,
              scene: scene.name,
              location: location.name,
            },
          });
          logFailure('import.scene_location_place.failed', error, {
            location: location.name,
            scene: scene.name,
            table: tableName,
          });
        }
      } else if (restoredLocation) {
        // Локация создана, но сетка/фон сцены с ней не совпали.
        warnings.push({
          code: 'location_scene_skipped',
          params: {
            table: tableName,
            scene: scene.name,
            location: location.name,
          },
        });
      }
      // Локация не создана — предупреждение уже было на шаге 2; пробуем
      // сохранить хотя бы главу.
      await tryPlaceInChapter(fallbackChapterId);
      continue;
    }

    if (scene.chapterRef !== undefined) {
      const chapterId = chapterIdByRef.get(scene.chapterRef);
      // Если глава не создана, предупреждение уже было на шаге 1.
      if (chapterId) await tryPlaceInChapter(chapterId);
    }
  }

  // 4. Порталы 5.2: цель задана индексом сцены, а id и `sc_…` выданы заново.
  // Ставим после расстановки: сервис проверяет, что цель существует и лежит
  // в той же локации. Частичный сбой не теряет сцены — только порталы.
  for (let index = 0; index < list.length; index += 1) {
    const scene = list[index];
    const portals = scene.portals;
    if (!portals || portals.length === 0) continue;
    const record = createdByIndex.get(index);
    const sourceLocation = placedLocationByIndex.get(index);
    if (!record || sourceLocation === undefined) {
      warnings.push({
        code: 'portal_restore_failed',
        params: { table: tableName, scene: scene.name },
      });
      continue;
    }
    const restored: ScenePortal[] = [];
    let skipped = 0;
    for (const portal of portals) {
      const target = createdByIndex.get(portal.targetSceneIndex);
      const targetLocation = placedLocationByIndex.get(portal.targetSceneIndex);
      if (
        !target ||
        target.id === record.id ||
        targetLocation !== sourceLocation
      ) {
        skipped += 1;
        continue;
      }
      restored.push({
        id: newPortalId(),
        targetSceneId: target.id,
        x: portal.x,
        y: portal.y,
        ...(portal.label === undefined ? {} : { label: portal.label }),
      });
    }
    if (skipped > 0) {
      warnings.push({
        code: 'portal_restore_failed',
        params: { table: tableName, scene: scene.name },
      });
    }
    if (restored.length === 0) continue;
    try {
      // `placeScene` мог поднять `rev` сцены; берём актуальную ревизию для
      // `If-Match`, чтобы PATCH порталов не упал на устаревшем значении.
      const fresh = await getPartyScene(party, actorUid, record.id);
      await updatePartyScene(
        party,
        actorUid,
        record.id,
        { portals: restored },
        fresh.rev,
      );
    } catch (error) {
      warnings.push({
        code: 'portal_restore_failed',
        params: { table: tableName, scene: scene.name },
      });
      logFailure('import.portal_restore.failed', error, {
        scene: scene.name,
        table: tableName,
      });
    }
  }

  // 5. Активная сцена — по индексу в файле: сбой другой сцены не сдвигает
  // выбор на соседнюю.
  const active =
    activeSceneIndex === undefined
      ? undefined
      : createdByIndex.get(activeSceneIndex);
  if (active) {
    try {
      await setPartyActiveScene(party, actorUid, active.id);
    } catch (error) {
      logFailure('import.active_scene_restore.failed', error, {
        sceneId: active.id,
        table: tableName,
      });
    }
  }
}
