import {
  createChapter,
  createLocation,
  createPartyScene,
  placeScene,
  setPartyActiveScene,
  updatePartyScene,
  type PartyRecordV1,
} from '@/lib/parties';
import type { SceneRecord, SceneToken } from '@/lib/scene';

import type {
  PortableChapter,
  PortableLocation,
  PortableScene,
} from '../portable-table';
import type { ImportWarning } from './import-service';

/**
 * ─── LANDMARK: IMPORT LAYOUT ───────────────────────────────────────────────
 * Восстановление глав, локаций и расстановки переносимого стола. Формат уже
 * проверен (`portable-parse.ts`): ссылки существуют, индексы сцен в границах,
 * дублей нет. Здесь — только создание данных через сервис раскладки:
 *
 *   1. главы в порядке `order` (плотный порядок 0..n-1 в порядке файла);
 *   2. локации в порядке `order`; локация без главы не создаётся;
 *   3. сцены в порядке `scenes`: сцена локации создаётся с сеткой и фоном
 *      локации (конфликт в файле не размещается — сцена остаётся одиночной),
 *      затем `placeScene` ставит её в главу/локацию;
 *   4. активная сцена — по исходному индексу в `scenes`, а не по позиции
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
): Promise<SceneRecord> {
  const record = await createPartyScene(party, actorUid, {
    name: scene.name,
    grid: scene.grid,
    background: scene.background,
  });
  await updatePartyScene(
    party,
    actorUid,
    record.id,
    {
      primitives: scene.primitives,
      tokens: portableTokens(scene, idMap),
      visibleToPlayers: scene.visibleToPlayers,
      ...(scene.initiative === undefined
        ? {}
        : { initiative: scene.initiative }),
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
      console.error('Import: chapter restore failed', error);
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
        grid: { unit: location.grid.unit, size: location.grid.size },
        background: location.background,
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
      console.error('Import: location restore failed', error);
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
      );
    } catch (error) {
      warnings.push({
        code: 'scene_restore_failed',
        params: { table: tableName, scene: scene.name },
      });
      console.error('Import: scene restore failed', error);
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
        console.error('Import: scene chapter placement failed', error);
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
          console.error('Import: scene location placement failed', error);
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

  // 4. Активная сцена — по индексу в файле: сбой другой сцены не сдвигает
  // выбор на соседнюю.
  const active =
    activeSceneIndex === undefined
      ? undefined
      : createdByIndex.get(activeSceneIndex);
  if (active) {
    try {
      await setPartyActiveScene(party, actorUid, active.id);
    } catch (error) {
      console.error('Import: active scene restore failed', error);
    }
  }
}
