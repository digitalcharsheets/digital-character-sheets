import {
  SCENE_LIMITS,
  type SceneBackground,
  type SceneGrid,
  type SceneGridUnit,
} from '@/lib/scene';
import { isChapterId, isLocationId, isSceneId } from '@/lib/storage/shared';

import {
  isNonNegativeInteger,
  rectsOverlap,
  type GridRect,
} from './layout-geometry';
import { validateScenePortals } from './layout-portals';
import {
  isValidLocationCanvasSize,
  type PartyLocationCanvas,
} from './location-canvas';
import { isRecord, isValidDate, toIso, trimmedText } from './record-helpers';

export { findFreePlacement } from './layout-geometry';

export {
  isPortalProblemCode,
  validateScenePortals,
  type PortalLayoutScene,
} from './layout-portals';

/**
 * ─── LANDMARK: PARTY LAYOUT MODEL ─────────────────────────────────────────
 * Чистая модель глав, локаций и расстановки сцен в `party.json`: типы,
 * allowlist-нормализаторы чтения, проверка инвариантов и вспомогательные
 * функции для сервиса и UI. Без fs, React и Next — модуль можно звать и на
 * сервере (запись под локом стола), и в клиентском редакторе.
 *
 * Ссылки двусторонние: `location.scenes` хранит позиции, сцена — `locationId`.
 * Нормализатор проверяет только форму записи; существование родителей, XOR,
 * общую сетку/фон, непересечение и лимиты проверяет `validateSceneLayout`.
 * Он возвращает первую проблему, а не бросает исключение: битая ссылка
 * должна давать fail-closed ответ, а не частично собранную локацию.
 */

/** Глава — контейнер верхнего уровня: в ней лежат локации и одиночные сцены. */
export interface PartyChapterRecord {
  id: string;
  name: string;
  /** Ручной порядок в списке мастера; не зависит от позиций сцен. */
  order: number;
  createdAt: string;
  updatedAt: string;
}

/** Общая сетка локации: сцены внутри обязаны совпадать с ней по `unit`/`size`. */
export interface PartyLocationGrid {
  unit: SceneGridUnit;
  /** Размер клетки в единицах `unit`: 5 футов или 2 метра. */
  size: number;
}

/** Позиция сцены в клетках локации: левый верхний угол, целые неотрицательные. */
export interface PlacementPoint {
  x: number;
  y: number;
}

/** Расстановка: сцена и её левый верхний угол на общей сетке локации. */
export interface LocationScenePlacement extends PlacementPoint {
  sceneId: string;
}

/**
 * Локация — мозаика сцен на фиксированном холсте. `cols`/`rows` — размер
 * холста в клетках (8…480): каждая размещённая сцена обязана целиком в него
 * влезать. `grid` и `background` принадлежат локации, а размеры сцен
 * (`grid.cols/rows`) остаются у сцены и могут различаться; общими обязаны быть
 * только `unit`/`size` и фон — иначе обзор собирает разнородные карты.
 */
export interface PartyLocationRecord extends PartyLocationCanvas {
  id: string;
  chapterId: string;
  name: string;
  /** Ручной порядок в списке мастера; не зависит от `x`/`y`. */
  order: number;
  grid: PartyLocationGrid;
  background: SceneBackground;
  /**
   * Показывать ли локацию игрокам в их вкладке «Сцены» (party v5): по
   * умолчанию выключено, как у сцен. Композитная карта игрока строится по
   * всем сценам локации и никогда не содержит токенов/порталов.
   */
  visibleToPlayers: boolean;
  scenes: LocationScenePlacement[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Структурный минимум сцены для проверки раскладки: примитивы, токены и имя к
 * главам и локациям отношения не имеют. Так модель принимает и полную
 * v4-запись сцены, и лёгкий объект в тестах и на клиенте.
 */
export interface LayoutScene {
  id: string;
  grid: SceneGrid;
  background: SceneBackground;
  /** Одиночная сцена в главе; с `locationId` несовместим (XOR). */
  chapterId?: string;
  /** Сцена внутри локации; глава наследуется через неё. */
  locationId?: string;
  /**
   * Переходы сцены: нужны проверке «цель существует и в той же локации».
   * Сцена без локации порталов иметь не может. Валидатору достаточно id и
   * цели, поэтому лёгкая сводка может не хранить координаты и подпись.
   */
  portals?: readonly { id: string; targetSceneId: string }[];
}

/**
 * Коды проблем раскладки. Сервис переводит их в fail-closed ответ, поэтому
 * каждый код называет конкретное нарушение, а не «невалидный layout»:
 *
 * - `duplicate_id` — повтор id главы, локации или сцены;
 * - `too_many_chapters` / `too_many_locations` — превышен лимит стола;
 * - `too_many_scenes_in_location` — в локации больше 20 сцен;
 * - `unknown_chapter` — `chapterId` локации или сцены не найден;
 * - `unknown_location` — `locationId` сцены не найден;
 * - `unknown_scene` — `sceneId` в `location.scenes` не найден;
 * - `duplicate_scene` — сцена стоит более чем в одной локации;
 * - `scene_parent_mismatch` — нарушен XOR или согласие `location.scenes` ↔
 *   `scene.locationId` (включая сцену в локации с `chapterId`);
 * - `grid_mismatch` / `background_mismatch` — сцена не совпадает с локацией;
 * - `invalid_canvas` — `cols`/`rows` локации не целые в диапазоне 8…480;
 * - `invalid_position` — `x`/`y` не целые неотрицательные;
 * - `scene_out_of_canvas` — сцена выходит за холст локации
 *   (`x + cols > location.cols` или `y + rows > location.rows`);
 * - `placement_overlap` — прямоугольники сцен в локации пересекаются;
 * - `resize_no_space` — авто-подгонка PATCH сцены (новый `grid`) не нашла
 *   места на холсте в допустимом пределе роста; валидатор этот код не
 *   возвращает, его отдаёт сервис сцены (`layout-resize-fit`);
 * - `invalid_name` — пустое имя или длиннее лимита;
 * - `invalid_order` — `order` не целое неотрицательное;
 * - `portal_on_non_location` — у сцены без локации есть порталы;
 * - `portal_target_self` — портал ведёт в саму сцену;
 * - `portal_target_unknown` — цель портала не существует;
 * - `portal_target_mismatch` — цель портала не в той же локации, что источник
 *   (включая цель без локации).
 *
 * Коды `portal_*` — нарушения ссылочной целостности: при чтении сохранённой
 * раскладки они дают `409 broken_reference`, при попытке записать такой
 * портал — `409 layout_conflict`.
 */
export type LayoutProblemCode =
  | 'duplicate_id'
  | 'too_many_chapters'
  | 'too_many_locations'
  | 'too_many_scenes_in_location'
  | 'unknown_chapter'
  | 'unknown_location'
  | 'unknown_scene'
  | 'duplicate_scene'
  | 'scene_parent_mismatch'
  | 'grid_mismatch'
  | 'background_mismatch'
  | 'invalid_canvas'
  | 'invalid_position'
  | 'scene_out_of_canvas'
  | 'placement_overlap'
  | 'resize_no_space'
  | 'invalid_name'
  | 'invalid_order'
  | 'portal_on_non_location'
  | 'portal_target_self'
  | 'portal_target_unknown'
  | 'portal_target_mismatch';

/**
 * Одна проблема раскладки. Поля-ссылки заполнены, только если проблема к ним
 * относится. `message` — техническое описание для лога и тестов; текст для
 * пользователя строится по `code` через i18n.
 */
export interface LayoutProblem {
  code: LayoutProblemCode;
  message: string;
  sceneId?: string;
  chapterId?: string;
  locationId?: string;
  /** Проблемный портал (для кодов `portal_*`). */
  portalId?: string;
  /** Цель проблемного портала (для кодов `portal_*`). */
  targetSceneId?: string;
}

/** Вход проверки раскладки: уже нормализованные записи и сцены. */
export interface SceneLayoutInput {
  chapters: readonly PartyChapterRecord[];
  locations: readonly PartyLocationRecord[];
  scenes: readonly LayoutScene[];
}

const BACKGROUND_VALUES: ReadonlySet<string> = new Set([
  'stone-dark',
  'paper',
  'none',
]);

const UNIT_VALUES: ReadonlySet<string> = new Set(['ft', 'm']);

function isValidName(value: unknown, maxChars: number): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxChars;
}

function normalizeLocationGrid(value: unknown): PartyLocationGrid | null {
  if (!isRecord(value)) return null;
  if (typeof value.unit !== 'string' || !UNIT_VALUES.has(value.unit)) {
    return null;
  }
  if (
    !isNonNegativeInteger(value.size) ||
    value.size < SCENE_LIMITS.cellSizeMin ||
    value.size > SCENE_LIMITS.cellSizeMax
  ) {
    return null;
  }
  return { unit: value.unit as SceneGridUnit, size: value.size };
}

function normalizeBackground(value: unknown): SceneBackground | null {
  if (typeof value !== 'string' || !BACKGROUND_VALUES.has(value)) return null;
  return value as SceneBackground;
}

function normalizePlacement(value: unknown): LocationScenePlacement | null {
  if (!isRecord(value)) return null;
  if (!isSceneId(value.sceneId)) return null;
  if (!isNonNegativeInteger(value.x) || !isNonNegativeInteger(value.y)) {
    return null;
  }
  return { sceneId: value.sceneId, x: value.x, y: value.y };
}

/**
 * Нормализаторы чтения. Собирают запись заново по allowlist: лишние поля из
 * ручной правки не попадут ни в память, ни в следующий ответ. Возвращают
 * `null`, если форма записи неверна: глава и локация — единое целое, и
 * наполовину собранная запись опаснее отсутствующей.
 *
 * Существование `chapterId`/`sceneId` и согласие ссылок здесь не проверяются:
 * для этого нужен полный набор данных, и это работа `validateSceneLayout`.
 * Лимит 20 сцен, дубли и пересечения — смысловые инварианты, а не форма
 * записи: их тоже проверяет валидатор, чтобы чтение не «чинило» раскладку
 * молча.
 */

export function normalizeChapter(value: unknown): PartyChapterRecord | null {
  if (!isRecord(value)) return null;
  if (!isChapterId(value.id)) return null;

  const name = trimmedText(value.name);
  if (!name || name.length > SCENE_LIMITS.chapterNameChars) return null;
  if (!isNonNegativeInteger(value.order)) return null;
  if (!isValidDate(value.createdAt) || !isValidDate(value.updatedAt)) {
    return null;
  }

  return {
    id: value.id,
    name,
    order: value.order,
    createdAt: toIso(value.createdAt),
    updatedAt: toIso(value.updatedAt),
  };
}

export function normalizeLocation(value: unknown): PartyLocationRecord | null {
  if (!isRecord(value)) return null;
  if (!isLocationId(value.id)) return null;
  if (!isChapterId(value.chapterId)) return null;

  const name = trimmedText(value.name);
  if (!name || name.length > SCENE_LIMITS.locationNameChars) return null;
  if (!isNonNegativeInteger(value.order)) return null;

  // Холст обязателен в v4: запись без него переводит только offline
  // `data:upgrade` (v3 → v4), рантайм старые версии не читает.
  if (
    !isValidLocationCanvasSize(value.cols) ||
    !isValidLocationCanvasSize(value.rows)
  ) {
    return null;
  }

  const grid = normalizeLocationGrid(value.grid);
  if (!grid) return null;
  const background = normalizeBackground(value.background);
  if (!background) return null;

  if (!Array.isArray(value.scenes)) return null;
  const scenes: LocationScenePlacement[] = [];
  for (const raw of value.scenes) {
    const placement = normalizePlacement(raw);
    // Битый элемент не отбрасываем по одному: иначе сцена молча потеряет
    // позицию, а `scene.locationId` разойдётся с `location.scenes`. Лучше
    // не прочитать запись целиком, чем принять её частично.
    if (!placement) return null;
    scenes.push(placement);
  }

  if (!isValidDate(value.createdAt) || !isValidDate(value.updatedAt)) {
    return null;
  }

  return {
    id: value.id,
    chapterId: value.chapterId,
    name,
    order: value.order,
    cols: value.cols,
    rows: value.rows,
    grid,
    background,
    // Поле появилось в v5; отсутствие в старых данных трактуем как «скрыто»,
    // чтобы случайно не открыть игрокам локации при чтении без миграции.
    visibleToPlayers: value.visibleToPlayers === true,
    scenes,
    createdAt: toIso(value.createdAt),
    updatedAt: toIso(value.updatedAt),
  };
}

type ProblemRefs = Pick<
  LayoutProblem,
  'sceneId' | 'chapterId' | 'locationId' | 'portalId' | 'targetSceneId'
>;

function problem(
  code: LayoutProblemCode,
  message: string,
  refs: ProblemRefs = {},
): LayoutProblem {
  const result: LayoutProblem = { code, message };
  if (refs.sceneId !== undefined) result.sceneId = refs.sceneId;
  if (refs.chapterId !== undefined) result.chapterId = refs.chapterId;
  if (refs.locationId !== undefined) result.locationId = refs.locationId;
  if (refs.portalId !== undefined) result.portalId = refs.portalId;
  if (refs.targetSceneId !== undefined) {
    result.targetSceneId = refs.targetSceneId;
  }
  return result;
}

/**
 * Проверить инварианты глав, локаций и расстановки. Возвращает первую
 * проблему в детерминированном порядке или `null`, если всё согласовано.
 * Исключений нет: висячая ссылка — это проблема, а не падение запроса.
 *
 * Порядок проверок: лимиты и поля глав → лимиты и ссылки локаций → id сцен →
 * ссылки, дубли и позиции расстановки → родитель, сетка и фон сцен →
 * порталы → пересечения. Пересечения идут последними: прямоугольник сцены
 * можно посчитать только после того, как найдены сцена, её сетка и валидная
 * позиция, а согласованность родителей уже доказана. Порталы проверяются
 * после родителей: тогда `locationId` цели уже подтверждён.
 *
 * На вход подаются уже нормализованные записи: битые формы отсекают
 * `normalizeChapter`/`normalizeLocation` и разбор сцены v5.
 */
export function validateSceneLayout(
  input: SceneLayoutInput,
): LayoutProblem | null {
  const { chapters, locations, scenes } = input;

  // Главы: лимит важнее содержимого — запись сверх лимита отклоняется целиком.
  if (chapters.length > SCENE_LIMITS.chaptersPerParty) {
    return problem(
      'too_many_chapters',
      `Party has more than ${SCENE_LIMITS.chaptersPerParty} chapters.`,
    );
  }
  const chapterById = new Map<string, PartyChapterRecord>();
  for (const chapter of chapters) {
    if (chapterById.has(chapter.id)) {
      return problem('duplicate_id', `Duplicate chapter id ${chapter.id}.`, {
        chapterId: chapter.id,
      });
    }
    chapterById.set(chapter.id, chapter);
    if (!isValidName(chapter.name, SCENE_LIMITS.chapterNameChars)) {
      return problem(
        'invalid_name',
        `Chapter ${chapter.id} name is empty or too long.`,
        { chapterId: chapter.id },
      );
    }
    if (!isNonNegativeInteger(chapter.order)) {
      return problem(
        'invalid_order',
        `Chapter ${chapter.id} order must be a non-negative integer.`,
        { chapterId: chapter.id },
      );
    }
  }

  // Локации: сначала их собственные поля и ссылка на главу. Расстановку
  // разбираем после карты сцен, иначе `sceneId` нечем проверить.
  if (locations.length > SCENE_LIMITS.locationsPerParty) {
    return problem(
      'too_many_locations',
      `Party has more than ${SCENE_LIMITS.locationsPerParty} locations.`,
    );
  }
  const locationById = new Map<string, PartyLocationRecord>();
  for (const location of locations) {
    if (locationById.has(location.id)) {
      return problem('duplicate_id', `Duplicate location id ${location.id}.`, {
        locationId: location.id,
      });
    }
    locationById.set(location.id, location);
    if (!isValidName(location.name, SCENE_LIMITS.locationNameChars)) {
      return problem(
        'invalid_name',
        `Location ${location.id} name is empty or too long.`,
        { locationId: location.id },
      );
    }
    if (!isNonNegativeInteger(location.order)) {
      return problem(
        'invalid_order',
        `Location ${location.id} order must be a non-negative integer.`,
        { locationId: location.id },
      );
    }
    if (!chapterById.has(location.chapterId)) {
      return problem(
        'unknown_chapter',
        `Location ${location.id} references unknown chapter ${location.chapterId}.`,
        { chapterId: location.chapterId, locationId: location.id },
      );
    }
    // Холст — часть формы локации; нормализатор уже отсеивает битый, но
    // валидатор вызывают и напрямую, поэтому проверяем и здесь.
    if (
      !isValidLocationCanvasSize(location.cols) ||
      !isValidLocationCanvasSize(location.rows)
    ) {
      return problem(
        'invalid_canvas',
        `Location ${location.id} canvas must be integers ${SCENE_LIMITS.locationCanvasMin}…${SCENE_LIMITS.locationCanvasMax}.`,
        { locationId: location.id },
      );
    }
    if (location.scenes.length > SCENE_LIMITS.scenesPerLocation) {
      return problem(
        'too_many_scenes_in_location',
        `Location ${location.id} has more than ${SCENE_LIMITS.scenesPerLocation} scenes.`,
        { locationId: location.id },
      );
    }
  }

  // Сцены: id уникальны, иначе непонятно, какую из них ставить в локацию.
  const sceneById = new Map<string, LayoutScene>();
  for (const scene of scenes) {
    if (sceneById.has(scene.id)) {
      return problem('duplicate_id', `Duplicate scene id ${scene.id}.`, {
        sceneId: scene.id,
      });
    }
    sceneById.set(scene.id, scene);
  }

  // Расстановка: каждая ссылка существует, сцена не переиспользуется, а
  // позиция пригодна для вычисления прямоугольника. Карта `sceneId` →
  // `locationId` нужна ещё и для проверки родителей: сцена в локации обязана
  // объявлять именно её.
  const placementLocation = new Map<string, string>();
  for (const location of locations) {
    for (const placement of location.scenes) {
      if (!sceneById.has(placement.sceneId)) {
        return problem(
          'unknown_scene',
          `Location ${location.id} places unknown scene ${placement.sceneId}.`,
          { sceneId: placement.sceneId, locationId: location.id },
        );
      }
      if (placementLocation.has(placement.sceneId)) {
        return problem(
          'duplicate_scene',
          `Scene ${placement.sceneId} is placed in more than one location.`,
          { sceneId: placement.sceneId, locationId: location.id },
        );
      }
      placementLocation.set(placement.sceneId, location.id);
      if (
        !isNonNegativeInteger(placement.x) ||
        !isNonNegativeInteger(placement.y)
      ) {
        return problem(
          'invalid_position',
          `Scene ${placement.sceneId} position must be non-negative integers.`,
          { sceneId: placement.sceneId, locationId: location.id },
        );
      }
    }
  }

  // Родитель сцены и общие параметры локации. Сцена без родителя допустима:
  // её можно не включать ни в главу, ни в локацию.
  for (const scene of scenes) {
    const placedAt = placementLocation.get(scene.id);
    if (scene.chapterId !== undefined && scene.locationId !== undefined) {
      return problem(
        'scene_parent_mismatch',
        `Scene ${scene.id} has both chapterId and locationId.`,
        {
          sceneId: scene.id,
          chapterId: scene.chapterId,
          locationId: scene.locationId,
        },
      );
    }
    if (scene.locationId !== undefined) {
      const location = locationById.get(scene.locationId);
      if (!location) {
        return problem(
          'unknown_location',
          `Scene ${scene.id} references unknown location ${scene.locationId}.`,
          { sceneId: scene.id, locationId: scene.locationId },
        );
      }
      if (placedAt !== location.id) {
        return problem(
          'scene_parent_mismatch',
          placedAt === undefined
            ? `Scene ${scene.id} declares location ${location.id} but is not placed there.`
            : `Scene ${scene.id} is placed in ${placedAt} but declares location ${location.id}.`,
          { sceneId: scene.id, locationId: location.id },
        );
      }
      if (
        scene.grid.unit !== location.grid.unit ||
        scene.grid.size !== location.grid.size
      ) {
        return problem(
          'grid_mismatch',
          `Scene ${scene.id} grid does not match location ${location.id}.`,
          { sceneId: scene.id, locationId: location.id },
        );
      }
      if (scene.background !== location.background) {
        return problem(
          'background_mismatch',
          `Scene ${scene.id} background does not match location ${location.id}.`,
          { sceneId: scene.id, locationId: location.id },
        );
      }
      continue;
    }
    if (scene.chapterId !== undefined) {
      if (placedAt !== undefined) {
        return problem(
          'scene_parent_mismatch',
          `Scene ${scene.id} is placed in ${placedAt} but declares chapter ${scene.chapterId}.`,
          {
            sceneId: scene.id,
            chapterId: scene.chapterId,
            locationId: placedAt,
          },
        );
      }
      if (!chapterById.has(scene.chapterId)) {
        return problem(
          'unknown_chapter',
          `Scene ${scene.id} references unknown chapter ${scene.chapterId}.`,
          { sceneId: scene.id, chapterId: scene.chapterId },
        );
      }
      continue;
    }
    if (placedAt !== undefined) {
      return problem(
        'scene_parent_mismatch',
        `Scene ${scene.id} is placed in ${placedAt} but has no locationId.`,
        { sceneId: scene.id, locationId: placedAt },
      );
    }
  }

  // Порталы: цель существует, не сама сцена и лежит в той же локации.
  // Проверяем после родителей — тогда `locationId` целей уже подтверждён.
  for (const scene of scenes) {
    const portalProblem = validateScenePortals(scene, sceneById);
    if (portalProblem) return portalProblem;
  }

  // Холст и пересечения считаем по локациям: чужие сцены и другая сетка уже
  // отсеяны, поэтому достаточно прямоугольников `x..x+cols`, `y..y+rows`.
  // Выход за холст проверяется раньше пересечения: сцена за границей холста
  // не может стать валидной от соседей, и код ошибки должен назвать холст.
  for (const location of locations) {
    const rects: Array<GridRect & { sceneId: string }> = [];
    for (const placement of location.scenes) {
      // Ссылка, позиция и родитель уже проверены выше, поэтому сцена и
      // координаты здесь определены.
      const scene = sceneById.get(placement.sceneId)!;
      const rect = {
        sceneId: placement.sceneId,
        x: placement.x,
        y: placement.y,
        cols: scene.grid.cols,
        rows: scene.grid.rows,
      };
      if (
        rect.x + rect.cols > location.cols ||
        rect.y + rect.rows > location.rows
      ) {
        return problem(
          'scene_out_of_canvas',
          `Scene ${scene.id} does not fit the ${location.cols}×${location.rows} canvas of location ${location.id}.`,
          { sceneId: scene.id, locationId: location.id },
        );
      }
      const hit = rects.find((other) => rectsOverlap(other, rect));
      if (hit) {
        return problem(
          'placement_overlap',
          `Scene ${scene.id} overlaps scene ${hit.sceneId} in location ${location.id}.`,
          { sceneId: scene.id, locationId: location.id },
        );
      }
      rects.push(rect);
    }
  }

  return null;
}

/**
 * Сравнение по ручному порядку, затем по времени создания и id. Время
 * сравниваем как момент, а не как строку: запись из старого или ручного файла
 * может прийти со смещением часового пояса. Тай-брейк по id делает порядок
 * детерминированным, даже если `order` и `createdAt` совпали.
 */
function compareByOrderThenCreated(
  a: { order: number; createdAt: string; id: string },
  b: { order: number; createdAt: string; id: string },
): number {
  if (a.order !== b.order) return a.order - b.order;
  const at = Date.parse(a.createdAt);
  const bt = Date.parse(b.createdAt);
  if (Number.isFinite(at) && Number.isFinite(bt)) {
    if (at !== bt) return at - bt;
  } else if (a.createdAt !== b.createdAt) {
    return a.createdAt < b.createdAt ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Копия списка глав в порядке мастера: `order`, затем createdAt, затем id. */
export function sortChapters(
  chapters: readonly PartyChapterRecord[],
): PartyChapterRecord[] {
  return [...chapters].sort(compareByOrderThenCreated);
}

/** Копия списка локаций в порядке мастера; расстановка сцен не меняется. */
export function sortLocations(
  locations: readonly PartyLocationRecord[],
): PartyLocationRecord[] {
  return [...locations].sort(compareByOrderThenCreated);
}

function nextOrder(records: readonly { order: number }[]): number {
  let max = -1;
  for (const record of records) {
    if (isNonNegativeInteger(record.order) && record.order > max) {
      max = record.order;
    }
  }
  return max + 1;
}

/** Следующий `order` для новой главы: максимум существующих плюс один. */
export function nextChapterOrder(
  chapters: readonly PartyChapterRecord[],
): number {
  return nextOrder(chapters);
}

/** Следующий `order` для новой локации: максимум существующих плюс один. */
export function nextLocationOrder(
  locations: readonly PartyLocationRecord[],
): number {
  return nextOrder(locations);
}
