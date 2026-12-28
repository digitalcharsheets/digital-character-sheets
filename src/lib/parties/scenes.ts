import fs from 'node:fs/promises';

import { quarantineFile } from '@/lib/characters';
import { logFailure } from '@/lib/log';
import {
  asPayload,
  DEFAULT_BACKGROUND,
  DEFAULT_GRID,
  DEFAULT_TEXTURE,
  isRecord,
  normalizeBackground,
  normalizeGrid,
  normalizeSceneRecord,
  normalizeTexture,
  parseScenePatch,
  parseSceneValue,
  PartySceneError,
  SCENE_SCHEMA_VERSION,
  text,
  type PartySceneReason,
  type PlayerSceneList,
  type SceneActiveState,
  type SceneBackground,
  type SceneGrid,
  type SceneGridUnit,
  type SceneInitiative,
  type SceneInitiativeEntry,
  type SceneList,
  type ScenePatch,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneShapePrimitive,
  type SceneToken,
  type SceneTokenKind,
  type SceneTokenSize,
} from '@/lib/scene';
import {
  getPartySceneFile,
  getPartyScenesDir,
  isSafeId,
  readThroughCache,
  withSheetLock,
  writeJsonAtomic,
} from '@/lib/storage';
import {
  isMemberId,
  isSceneId,
  isScenePrimitiveId,
  isSceneTokenId,
  newSceneId,
} from '@/lib/storage/shared';

import { requireGm } from './access';
/**
 * ─── LANDMARK: PARTY SCENES ───────────────────────────────────────────────
 * Сцена — векторный JSON (`scenes/<id>.json`), а не картинка: у бэкапа нет
 * media-пайплайна, лимиты предсказуемы, темы работают на тех же токенах.
 * Примитивы и токены лежат одним файлом на сцену, поэтому перетаскивание
 * токена не переписывает участников и гранты стола.
 *
 * Всё, что видит игрок, собирает display-слой отдельно: здесь сцена отдаётся
 * мастеру целиком (включая скрытые токены и подписи). Скрытие — обязанность
 * allowlist-а экрана, а не этого модуля.
 *
 * Запись: `writeJsonAtomic` с `.bak` под локом `party:<id>` вместе с
 * `party.json`, потому что `scenesRev` и `activeSceneId` живут в записи
 * стола. `rev` стола при правке сцены не растёт (`keepRevision`): иначе
 * каждый токен ломал бы `If-Match` переименования стола.
 *
 * Битый файл сцены копируется в карантин и пропускается в списке; файл более
 * новой версии не перезаписывается и не считается битым.
 */

import { revMatches, type ExpectedRev } from './if-match';
import {
  validateSceneLayout,
  validateScenePortals,
  type PartyLocationRecord,
} from './layout';
import { autoFitSceneResize } from './layout-resize-fit';
import { getPartyLayout, getPartyLayoutSnapshot } from './layout-service';
import {
  commitLayoutChange,
  layoutConflict,
  readLayoutScenes,
  stripIncomingPortals,
} from './layout-service-core';
import { jsonByteLength, SCENE_LIMITS } from './limits';
import { listPlayerVisibleLocations } from './player-locations';
import type { PartyRecordV1 } from './record';
import { sceneContentChange } from './scene-topic';
import type { PartySceneList } from './scene-view';
import { assertGm, assertWritable, memberIdsOf } from './scenes-policy';
import {
  listSceneFiles,
  readSceneFile,
  readScenes,
  removeSceneFile,
  sortBySceneOrder,
  writeSceneFile,
} from './scenes-store';
import { assertPartyDirFits, readPartyRecord, updateParty } from './store';

export { PartySceneError, type PartySceneReason } from '@/lib/scene';
export { normalizeSceneRecord } from '@/lib/scene';

/**
 * Список сцен мастера. Архивный стол читается, но не правится: список нужен,
 * чтобы показать, что было на экране до архивации.
 */
export async function listPartyScenes(
  party: PartyRecordV1,
  actorUid: string,
): Promise<PartySceneList> {
  // Раскладка и свежая запись стола — из одного чтения party: сервис проверяет
  // целостность ссылок и отдаёт запись, из которой берутся `activeSceneId` и
  // `scenesRev` (второй readPartyRecord разъехался бы с деревом при гонке).
  const { party: fresh, layout } = await getPartyLayoutSnapshot(
    party,
    actorUid,
  );
  const activeSceneId = fresh.activeSceneId ?? null;
  return {
    scenes: layout.scenes.map((record) => ({
      id: record.id,
      name: record.name,
      grid: record.grid,
      background: record.background,
      texture: record.texture,
      rev: record.rev,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      primitiveCount: record.primitives.length,
      tokenCount: record.tokens.length,
      visibleTokenCount: record.tokens.filter((token) => token.visible).length,
      active: record.id === activeSceneId,
      visibleToPlayers: record.visibleToPlayers,
      ...(record.chapterId === undefined
        ? {}
        : { chapterId: record.chapterId }),
      ...(record.locationId === undefined
        ? {}
        : { locationId: record.locationId }),
    })),
    chapters: layout.chapters,
    locations: layout.locations,
    activeSceneId,
    scenesRev: fresh.scenesRev,
  };
}

/**
 * Сцены, которые мастер разрешил игрокам: витрина вкладки «Сцены». Счётчики
 * считаются только по видимым объектам, поэтому скрытые токены не утекают
 * даже числом, а `activeSceneId` отдаётся лишь для открытой сцены: `id`
 * скрытой активной сцены подтвердил бы её существование. Чтение каждой сцены
 * — как для мастера, но фильтр `visibleToPlayers` применяется здесь, а не в
 * UI.
 */
export async function listPlayerVisibleScenes(
  party: PartyRecordV1,
): Promise<PlayerSceneList> {
  const records = await readScenes(party.id, memberIdsOf(party));
  const activeSceneId = party.activeSceneId ?? null;
  const scenes = records
    .filter((record) => record.visibleToPlayers)
    .map((record) => ({
      id: record.id,
      name: record.name,
      grid: { ...record.grid },
      background: record.background,
      texture: record.texture,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      primitiveCount: record.primitives.length,
    }));
  return {
    scenes,
    // Локации открываются отдельным флагом; сцены в них — композитной картой
    // без токенов, поэтому счётчиков токенов у игрока нет вовсе.
    locations: listPlayerVisibleLocations(party),
    activeSceneId:
      activeSceneId !== null &&
      scenes.some((scene) => scene.id === activeSceneId)
        ? activeSceneId
        : null,
  };
}

/**
 * Одна разрешённая сцена целиком; `null` — нет сцены или она не открыта.
 * Сцена из открытой игрокам локации доступна и без собственного флага:
 * композитная карта локации показывает все её сцены (Q1/Q3), и клик по
 * области сцены должен открывать её просмотр. Токены игроку всё равно не
 * отдаются — это решает роут (`includeTokens: false`).
 */
export async function readPlayerVisibleScene(
  party: PartyRecordV1,
  sceneId: string,
): Promise<SceneRecord | null> {
  if (!isSceneId(sceneId)) return null;
  const scene = await readSceneFile(party.id, sceneId, memberIdsOf(party));
  if (!scene) return null;
  if (scene.visibleToPlayers) return scene;
  const location = scene.locationId
    ? party.locations.find(
        (candidate) =>
          candidate.id === scene.locationId && candidate.visibleToPlayers,
      )
    : undefined;
  return location ? scene : null;
}

/**
 * Активная сцена для публичного экрана. Отдельный вход, а не `getPartyScene`:
 * display-слой не должен получать доступ к произвольной сцене по id и не
 * проверяет права — валидацию токена уже сделал `resolvePartyDisplay`.
 */
export async function readActivePartyScene(
  party: PartyRecordV1,
): Promise<SceneRecord | null> {
  const sceneId = party.activeSceneId;
  if (!sceneId) return null;
  return readSceneFile(party.id, sceneId, memberIdsOf(party));
}

/** Одна сцена целиком; мастер видит и скрытые токены. */
export async function getPartyScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string,
): Promise<SceneRecord> {
  assertGm(party, actorUid);
  if (!isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }
  const record = await readSceneFile(party.id, sceneId, memberIdsOf(party));
  if (!record) {
    throw new PartySceneError(404, 'not_found', 'Scene not found.');
  }
  return record;
}

/** Общий пролог мутаций сцены: лок стола, перечитывание записи, права. */
async function withSceneLock<T>(
  party: PartyRecordV1,
  actorUid: string,
  run: (current: PartyRecordV1) => Promise<T>,
): Promise<T> {
  return withSheetLock(`party:${party.id}`, async () => {
    const current = await readPartyRecord(party.id);
    if (!current) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    assertGm(current, actorUid);
    assertWritable(current);
    return run(current);
  });
}

/** Создать сцену; первая сцена (или замена пропавшей) сразу активна. */
export async function createPartyScene(
  party: PartyRecordV1,
  actorUid: string,
  input: unknown,
  options: { nowMs?: number } = {},
): Promise<SceneRecord> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isRecord(input)) {
    throw new PartySceneError(
      400,
      'invalid_payload',
      'Scene must be an object.',
    );
  }
  // Порталы ставятся только после создания сцены: цель должна существовать
  // в той же локации, а новая сцена ещё не размещена и не имеет id-цели.
  if (input.portals !== undefined) {
    throw new PartySceneError(
      400,
      'invalid_payload',
      'Portals are set with PATCH after the scene is created.',
    );
  }

  const nowMs = options.nowMs ?? Date.now();
  const now = new Date(nowMs).toISOString();
  const { name, grid, background, texture } = asPayload(() => ({
    name: text(input.name, {
      required: true,
      max: SCENE_LIMITS.nameChars,
      label: 'name',
    }),
    grid:
      input.grid === undefined
        ? { ...DEFAULT_GRID }
        : normalizeGrid(input.grid),
    background:
      input.background === undefined
        ? DEFAULT_BACKGROUND
        : normalizeBackground(input.background),
    // Фактура — выбор мастера при создании: без поля новая сцена остаётся
    // без фактур (`off`), как и мигрированные старые.
    texture:
      input.texture === undefined
        ? DEFAULT_TEXTURE
        : normalizeTexture(input.texture),
  }));

  return withSceneLock(party, actorUid, async (current) => {
    const memberIds = memberIdsOf(current);
    const files = await listSceneFiles(party.id);
    if (files.length >= SCENE_LIMITS.scenesPerParty) {
      throw new PartySceneError(
        409,
        'quota_exceeded',
        `A party holds at most ${SCENE_LIMITS.scenesPerParty} scenes.`,
        { limit: 'scenes' },
      );
    }

    const id = await allocateSceneId(party.id);
    const record: SceneRecord = {
      v: SCENE_SCHEMA_VERSION,
      id,
      name,
      grid,
      background,
      texture,
      primitives: [],
      tokens: [],
      visibleToPlayers: false,
      rev: 1,
      createdAt: now,
      updatedAt: now,
    };
    await writeSceneFile(party.id, record);

    const keepActive =
      current.activeSceneId !== undefined &&
      (await readSceneFile(party.id, current.activeSceneId, memberIds)) !==
        null;
    try {
      const updated = await updateParty(
        party.id,
        (fresh) => ({
          ...fresh,
          scenesRev: fresh.scenesRev + 1,
          sceneOrder: [...(fresh.sceneOrder ?? []), record.id],
          ...(keepActive ? {} : { activeSceneId: record.id }),
        }),
        { locked: true, keepRevision: true, nowMs },
      );
      if (!updated) {
        throw new PartySceneError(404, 'not_found', 'Party not found.');
      }
    } catch (error) {
      // Файл сцены уже на диске: без отката осиротевшая сцена осталась бы
      // в списке после сбоя записи party.json.
      try {
        await removeSceneFile(party.id, id);
      } catch (cleanupError) {
        logFailure('parties.scene.remove.failed', cleanupError, {
          partyId: party.id,
          sceneId: id,
        });
      }
      throw error;
    }
    return record;
  });
}

/**
 * Правка сцены: `expectedRev` — `rev` или список тегов из `If-Match`
 * (запись проходит, если текущая ревизия входит в список); `any` — без сверки.
 */
export async function updatePartyScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string,
  input: unknown,
  expectedRev: ExpectedRev,
  options: { nowMs?: number } = {},
): Promise<SceneRecord> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }
  if (!isRecord(input)) {
    throw new PartySceneError(
      400,
      'invalid_payload',
      'Scene must be an object.',
    );
  }

  const nowMs = options.nowMs ?? Date.now();
  return withSceneLock(party, actorUid, async (current) => {
    const memberIds = memberIdsOf(current);
    const existing = await readSceneFile(party.id, sceneId, memberIds);
    if (!existing) {
      throw new PartySceneError(404, 'not_found', 'Scene not found.');
    }
    if (!revMatches(expectedRev, existing.rev)) {
      throw new PartySceneError(
        409,
        'rev_mismatch',
        'The scene changed in another request.',
        { rev: existing.rev },
      );
    }

    // Неизменённая legacy-геометрия (координаты вне шага 0.5) переживает
    // PATCH: иначе tokens-only сохранение из ведения или правка имени
    // старой сцены упирались бы в 400. Новые значения проверяются строго.
    const patch = asPayload(() =>
      parseScenePatch(input, existing.grid, { legacy: existing }),
    );
    const candidate: SceneRecord = {
      ...existing,
      ...(patch.name === undefined ? {} : { name: patch.name }),
      ...(patch.grid === undefined ? {} : { grid: patch.grid }),
      ...(patch.background === undefined
        ? {}
        : { background: patch.background }),
      ...(patch.texture === undefined ? {} : { texture: patch.texture }),
      ...(patch.primitives === undefined
        ? {}
        : { primitives: patch.primitives }),
      ...(patch.tokens === undefined ? {} : { tokens: patch.tokens }),
      ...(patch.portals === undefined ? {} : { portals: patch.portals }),
      ...(patch.visibleToPlayers === undefined
        ? {}
        : { visibleToPlayers: patch.visibleToPlayers }),
      ...(patch.initiative === undefined
        ? {}
        : { initiative: patch.initiative }),
      rev: existing.rev + 1,
      updatedAt: new Date(nowMs).toISOString(),
    };

    // Порталы: сцена не знает соседей и `party.json`, поэтому цель («та же
    // локация», «не сама сцена») проверяет сервис. Делаем это до строгого
    // разбора кандидата, чтобы ошибка была `409 layout_conflict` с кодом, а
    // не `400 invalid_payload`. Раскладка читается один раз и переиспользуется
    // итоговой проверкой ниже.
    let cachedLayoutScenes: SceneRecord[] | null = null;
    if (patch.portals !== undefined) {
      const sceneLocations = new Map<
        string,
        { id: string; locationId?: string }
      >();
      if (existing.locationId !== undefined) {
        cachedLayoutScenes = (await getPartyLayout(current, actorUid)).scenes;
        for (const scene of cachedLayoutScenes) {
          sceneLocations.set(scene.id, {
            id: scene.id,
            locationId: scene.locationId,
          });
        }
      }
      sceneLocations.set(candidate.id, {
        id: candidate.id,
        locationId: candidate.locationId,
      });
      const portalProblem = validateScenePortals(candidate, sceneLocations);
      if (portalProblem) throw layoutConflict(portalProblem);
    }

    // Единый разбор кандидата: правка не может протащить то, что не пройдёт
    // проверку при следующем чтении с диска.
    const record = asPayload(() =>
      parseSceneValue(candidate, memberIds, true, { legacy: existing }),
    );
    // Авто-фит меняет только `party.json` (холст и позиции) и пишется вместе
    // со сценой: если сцена в локации сменила `grid.cols/rows`, раскладку
    // подгоняем под новый размер, а не отвечаем `409 layout_conflict`.
    let fittedLocation: PartyLocationRecord | null = null;
    if (existing.locationId !== undefined) {
      const layoutScenes =
        cachedLayoutScenes ?? (await getPartyLayout(current, actorUid)).scenes;
      // Сцена в локации делит сетку/фон и клетки с соседями: PATCH не должен
      // обойти layout-инварианты (иначе следующее чтение уйдёт в fail closed).
      // Смена общих unit/size/фона — только через updateLocation/applyToScenes.
      let locations = current.locations;
      const gridResized =
        patch.grid !== undefined &&
        (patch.grid.cols !== existing.grid.cols ||
          patch.grid.rows !== existing.grid.rows);
      if (gridResized) {
        const location = current.locations.find(
          (item) => item.id === existing.locationId,
        );
        // Пропавшую локацию не чиним: ссылку уже проверил getPartyLayout,
        // остальное поймает validateSceneLayout ниже.
        if (location) {
          const outcome = autoFitSceneResize({
            location: { cols: location.cols, rows: location.rows },
            placements: location.scenes,
            scenes: layoutScenes,
            resizedSceneId: record.id,
            nextGrid: record.grid,
          });
          if (outcome !== null && outcome.fit === null) {
            throw layoutConflict({
              code: 'resize_no_space',
              message: `Resized scene ${record.id} does not fit location ${location.id} within the auto-fit limit.`,
              sceneId: record.id,
              locationId: location.id,
            });
          }
          if (outcome !== null && outcome.fit.changed) {
            const nextLocation: PartyLocationRecord = {
              ...location,
              cols: outcome.fit.location.cols,
              rows: outcome.fit.location.rows,
              scenes: outcome.fit.location.placements,
              updatedAt: record.updatedAt,
            };
            fittedLocation = nextLocation;
            locations = current.locations.map((item) =>
              item.id === nextLocation.id ? nextLocation : item,
            );
          }
        }
      }
      const problem = validateSceneLayout({
        chapters: current.chapters,
        locations,
        scenes: layoutScenes.map((scene) => {
          const item = scene.id === record.id ? record : scene;
          return {
            id: item.id,
            grid: item.grid,
            background: item.background,
            ...(item.chapterId === undefined
              ? {}
              : { chapterId: item.chapterId }),
            ...(item.locationId === undefined
              ? {}
              : { locationId: item.locationId }),
            ...(item.portals === undefined ? {} : { portals: item.portals }),
          };
        }),
      });
      if (problem) throw layoutConflict(problem);
    }
    await writeSceneFile(party.id, record);
    const sceneChange = sceneContentChange(
      existing,
      record,
      fittedLocation !== null,
    );
    try {
      const updated = await updateParty(
        party.id,
        (fresh) => {
          const next = { ...fresh, scenesRev: fresh.scenesRev + 1 };
          if (fittedLocation) {
            // `fresh` прочитан под тем же локом: локация та же, что в фите.
            next.locations = fresh.locations.map((location) =>
              location.id === fittedLocation.id ? fittedLocation : location,
            );
          }
          return next;
        },
        {
          locked: true,
          keepRevision: true,
          nowMs,
          ...sceneChange,
        },
      );
      if (!updated) {
        throw new PartySceneError(404, 'not_found', 'Party not found.');
      }
    } catch (error) {
      // Сцена уже перезаписана: возвращаем прежнюю версию, иначе PATCH без
      // роста scenesRev оставил бы на диске новую ревизию. `party.json` при
      // сбое не менялся, поэтому холст и расстановка отката не требуют.
      try {
        await writeSceneFile(party.id, existing);
      } catch (restoreError) {
        logFailure('parties.scene.restore.failed', restoreError, {
          partyId: party.id,
          sceneId,
        });
      }
      throw error;
    }
    return record;
  });
}

/** Удалить сцену; если она была активной, экран переходит на соседнюю. */
export async function deletePartyScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string,
  options: { nowMs?: number } = {},
): Promise<SceneActiveState> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (!isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }

  return withSceneLock(party, actorUid, async (current) => {
    const memberIds = memberIdsOf(current);
    const existing = await readSceneFile(party.id, sceneId, memberIds);
    if (!existing) {
      throw new PartySceneError(404, 'not_found', 'Scene not found.');
    }
    const nowMs = options.nowMs ?? Date.now();
    const now = new Date(nowMs).toISOString();

    // Входящие порталы на удаляемую сцену снимаются той же операцией: иначе
    // сохранённая раскладка стала бы битой (цель исчезла). Сцены читаются до
    // удаления файла, а `readLayoutScenes` подтверждает, что существующие
    // ссылки целы, — иначе удаление могло бы «починить» чужую порчу молча.
    const scenes = await readLayoutScenes(current);
    const remaining = scenes.filter((scene) => scene.id !== sceneId);
    const cleaned = stripIncomingPortals(remaining, sceneId, now);
    const nextActive =
      current.activeSceneId === sceneId
        ? (cleaned.scenes[0]?.id ?? null)
        : (current.activeSceneId ?? null);

    await removeSceneFile(party.id, sceneId);
    let updated: PartyRecordV1;
    try {
      updated = await commitLayoutChange(
        party.id,
        cleaned.writes,
        (fresh) => {
          const next = { ...fresh, scenesRev: fresh.scenesRev + 1 };
          if (next.sceneOrder) {
            next.sceneOrder = next.sceneOrder.filter((id) => id !== sceneId);
          }
          if (
            next.locations.some((location) =>
              location.scenes.some(
                (placement) => placement.sceneId === sceneId,
              ),
            )
          ) {
            next.locations = next.locations.map((location) => ({
              ...location,
              scenes: location.scenes.filter(
                (placement) => placement.sceneId !== sceneId,
              ),
            }));
          }
          if (nextActive === null) delete next.activeSceneId;
          else next.activeSceneId = nextActive;
          return next;
        },
        nowMs,
      );
    } catch (error) {
      // Возвращаем удалённый файл: иначе откат затронутых сцен оставил бы
      // раскладку без цели порталов, а чтение ушло бы в broken_reference.
      try {
        await writeSceneFile(party.id, existing);
      } catch (restoreError) {
        logFailure('parties.scene.restore.failed', restoreError, {
          partyId: party.id,
          sceneId,
        });
      }
      throw error;
    }
    return {
      activeSceneId: updated.activeSceneId ?? null,
      scenesRev: updated.scenesRev,
    };
  });
}

/** Сохранить порядок сцен мастера (перетаскивание в списке). */
export async function reorderPartyScenes(
  party: PartyRecordV1,
  actorUid: string,
  ids: unknown,
  options: { nowMs?: number } = {},
): Promise<PartySceneList> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (
    !Array.isArray(ids) ||
    ids.length > SCENE_LIMITS.scenesPerParty ||
    !ids.every((id) => isSceneId(id)) ||
    new Set(ids).size !== ids.length
  ) {
    throw new PartySceneError(
      400,
      'invalid_payload',
      'ids must be unique scene ids.',
    );
  }
  const order = ids as string[];
  return withSceneLock(party, actorUid, async (current) => {
    const files = await listSceneFiles(party.id);
    const existing = new Set(files.map((file) => file.id));
    if (
      order.length !== existing.size ||
      order.some((id) => !existing.has(id))
    ) {
      throw new PartySceneError(
        409,
        'rev_mismatch',
        'The scene set changed; reload the list.',
      );
    }
    const updated = await updateParty(
      party.id,
      (fresh) => ({
        ...fresh,
        sceneOrder: order,
        scenesRev: fresh.scenesRev + 1,
      }),
      { locked: true, keepRevision: true, nowMs: options.nowMs },
    );
    if (!updated) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return listPartyScenes(updated, actorUid);
  });
}

/** Выбрать активную сцену (или снять выбор — экран останется пустым). */
export async function setPartyActiveScene(
  party: PartyRecordV1,
  actorUid: string,
  sceneId: string | null,
  options: { nowMs?: number } = {},
): Promise<SceneActiveState> {
  assertGm(party, actorUid);
  assertWritable(party);
  if (sceneId !== null && !isSceneId(sceneId)) {
    throw new PartySceneError(400, 'invalid_id', 'Invalid scene id.');
  }

  return withSceneLock(party, actorUid, async (current) => {
    if (sceneId !== null) {
      const scene = await readSceneFile(
        party.id,
        sceneId,
        memberIdsOf(current),
      );
      if (!scene) {
        throw new PartySceneError(404, 'not_found', 'Scene not found.');
      }
    }

    const updated = await updateParty(
      party.id,
      (fresh) => {
        const next = { ...fresh, scenesRev: fresh.scenesRev + 1 };
        if (sceneId === null) delete next.activeSceneId;
        else next.activeSceneId = sceneId;
        return next;
      },
      { locked: true, keepRevision: true, nowMs: options.nowMs },
    );
    if (!updated) {
      throw new PartySceneError(404, 'not_found', 'Party not found.');
    }
    return {
      activeSceneId: updated.activeSceneId ?? null,
      scenesRev: updated.scenesRev,
    };
  });
}

/** Свободный `sc_…`: 50 бит энтропии, коллизию проверяем по каталогу. */
async function allocateSceneId(partyId: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = newSceneId();
    const filePath = getPartySceneFile(partyId, id);
    if (!filePath) continue;
    try {
      await fs.access(filePath);
    } catch {
      return id;
    }
  }
  throw new PartySceneError(
    409,
    'quota_exceeded',
    'Could not allocate a scene id.',
  );
}

/** Тело `PATCH`: каждое переданное поле проверяется, отсутствующее — нет. */
