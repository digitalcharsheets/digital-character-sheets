import { type PartyLocationGrid } from '@/lib/parties/shared';
import {
  SCENE_LIMITS,
  type SceneBackground,
  type SceneGridUnit,
} from '@/lib/scene';

import type {
  PortableChapter,
  PortableLocation,
  PortableLocationScene,
  PortableTableWarning,
} from '../portable-table';
import {
  isRecord,
  readInteger,
  readRef,
  readText,
} from './portable-parse-fields';

/**
 * ─── LANDMARK: PORTABLE LAYOUT PARSE ────────────────────────────────────────
 * Главы, локации и расстановка в переносимом столе: разбор `chapters` и
 * `locations`, превращение legacy `folder` в главы и проверка ссылок
 * (`chapterRef`, `sceneIndex`) до того, как импорт начнёт создавать данные.
 *
 * Форма проверяется здесь; общая сетка/фон, непересечение и лимиты сервиса
 * окончательно проверяются `placeScene` при импорте, поэтому файл с
 * конфликтом не отвергается целиком — сцена просто не размещается. Холст
 * локации (5.3+) разбирается здесь; легаси-холст 5.0–5.2 и проверку
 * «сцена влезает в холст» собирает `portable-parse.ts`, когда уже известны
 * размеры сцен.
 */

const BACKGROUND_VALUES: ReadonlySet<string> = new Set([
  'stone-dark',
  'paper',
  'none',
]);
const GRID_UNITS: ReadonlySet<string> = new Set(['ft', 'm']);

/**
 * Локация после разбора формы: `cols`/`rows` есть, если файл 5.3+ их прислал;
 * для 5.0–5.2 их достраивает `portable-parse.ts` по bbox размещённых сцен.
 */
export type ParsedLocation = Omit<
  PortableLocation,
  'cols' | 'rows' | 'visibleToPlayers'
> & {
  cols?: number;
  rows?: number;
  /** 5.10+: необязателен на разборе; обязательность проверяет portable-parse. */
  visibleToPlayers?: boolean;
};

/** Минимум сцены, нужный раскладке: ссылка на главу и legacy-папка. */
export interface LayoutSceneEntry {
  chapterRef?: string;
  folder?: string;
}

interface LayoutItemBase {
  ref: string;
  name: string;
  order: number;
}

interface LayoutListOptions {
  limit: number;
  limitMessage: string;
  nameMax: number;
  /** Регистрация/проверка `ref`; ошибки складывает вызывающий. */
  claimRef: (ref: string, at: string) => void;
}

/**
 * Общий разбор массива глав/локаций: преамбула лимита, объект элемента,
 * `ref`/`name`/`order` и отбор битых элементов. Остальные поля разбирает
 * `parseRest`, получая уже проверенные базовые поля.
 */
function parseLayoutItems<T extends LayoutItemBase>(
  raw: unknown,
  label: string,
  errors: string[],
  options: LayoutListOptions,
  parseRest: (
    item: Record<string, unknown>,
    at: string,
    base: LayoutItemBase,
  ) => T | null,
): T[] {
  if (!Array.isArray(raw)) {
    errors.push(`${label}: ожидался массив.`);
    return [];
  }
  if (raw.length > options.limit) {
    errors.push(options.limitMessage);
    return [];
  }
  const items: T[] = [];
  raw.forEach((item, index) => {
    const at = `${label}[${index}]`;
    if (!isRecord(item)) {
      errors.push(`${at}: ожидался объект.`);
      return;
    }
    const started = errors.length;
    const ref = readRef(item.ref, `${at}.ref`, errors);
    if (ref !== undefined) options.claimRef(ref, at);
    const name = readText(item.name, `${at}.name`, options.nameMax, errors, {
      required: true,
    });
    const order = readInteger(item.order, `${at}.order`, errors, {
      required: true,
      min: 0,
    });
    if (
      errors.length > started ||
      ref === undefined ||
      name === undefined ||
      order === undefined
    ) {
      return;
    }
    const parsed = parseRest(item, at, { ref, name, order });
    if (parsed) items.push(parsed);
  });
  return items;
}

export function parseChapters(
  raw: unknown,
  label: string,
  errors: string[],
): PortableChapter[] {
  const seen = new Set<string>();
  return parseLayoutItems<PortableChapter>(
    raw,
    label,
    errors,
    {
      limit: SCENE_LIMITS.chaptersPerParty,
      limitMessage: `${label}: больше ${SCENE_LIMITS.chaptersPerParty} глав.`,
      nameMax: SCENE_LIMITS.chapterNameChars,
      claimRef: (ref, at) => {
        if (seen.has(ref)) {
          errors.push(`${at}.ref: ссылка «${ref}» повторяется.`);
        }
        seen.add(ref);
      },
    },
    (_item, _at, base) => base,
  );
}

export function parseLocations(
  raw: unknown,
  label: string,
  errors: string[],
  chapterRefs: ReadonlySet<string>,
  takenRefs: Set<string>,
  options: { requireCanvas: boolean; requireVisibility?: boolean },
): ParsedLocation[] {
  return parseLayoutItems<ParsedLocation>(
    raw,
    label,
    errors,
    {
      limit: SCENE_LIMITS.locationsPerParty,
      limitMessage: `${label}: больше ${SCENE_LIMITS.locationsPerParty} локаций.`,
      nameMax: SCENE_LIMITS.locationNameChars,
      claimRef: (ref, at) => {
        if (takenRefs.has(ref)) {
          errors.push(`${at}.ref: ссылка «${ref}» уже занята.`);
        }
        takenRefs.add(ref);
      },
    },
    (item, at, base) => {
      const started = errors.length;
      const chapterRef = readRef(item.chapterRef, `${at}.chapterRef`, errors);
      if (chapterRef !== undefined && !chapterRefs.has(chapterRef)) {
        errors.push(`${at}.chapterRef: неизвестная глава «${chapterRef}».`);
      }

      let grid: PartyLocationGrid | undefined;
      if (!isRecord(item.grid)) {
        errors.push(`${at}.grid: ожидался объект.`);
      } else {
        const unit = item.grid.unit;
        if (typeof unit !== 'string' || !GRID_UNITS.has(unit)) {
          errors.push(`${at}.grid.unit: ожидалось ft | m.`);
        }
        const size = readInteger(item.grid.size, `${at}.grid.size`, errors, {
          required: true,
          min: SCENE_LIMITS.cellSizeMin,
          max: SCENE_LIMITS.cellSizeMax,
        });
        if (
          typeof unit === 'string' &&
          GRID_UNITS.has(unit) &&
          size !== undefined
        ) {
          grid = { unit: unit as SceneGridUnit, size };
        }
      }

      // Холст 5.3+: пара целых 8…480. В 5.3+ он обязателен; в 5.0–5.2 поля
      // могли отсутствовать — тогда `portable-parse.ts` строит легаси-холст.
      // Частично присланная пара — ошибка в любой версии: угадывать вторую
      // сторону молча нельзя.
      let cols: number | undefined;
      let rows: number | undefined;
      if (item.cols !== undefined || item.rows !== undefined) {
        if (item.cols === undefined || item.rows === undefined) {
          errors.push(`${at}.cols/rows: холст локации задаётся парой.`);
        } else {
          cols = readInteger(item.cols, `${at}.cols`, errors, {
            required: true,
            min: SCENE_LIMITS.locationCanvasMin,
            max: SCENE_LIMITS.locationCanvasMax,
          });
          rows = readInteger(item.rows, `${at}.rows`, errors, {
            required: true,
            min: SCENE_LIMITS.locationCanvasMin,
            max: SCENE_LIMITS.locationCanvasMax,
          });
        }
      } else if (options.requireCanvas) {
        errors.push(
          `${at}.cols/rows: в формате 5.3+ холст локации обязателен.`,
        );
      }

      let visibleToPlayers: boolean | undefined;
      if (item.visibleToPlayers !== undefined) {
        if (typeof item.visibleToPlayers !== 'boolean') {
          errors.push(`${at}.visibleToPlayers: ожидалось true | false.`);
        } else {
          visibleToPlayers = item.visibleToPlayers;
        }
      } else if (options.requireVisibility) {
        errors.push(
          `${at}.visibleToPlayers: в формате 5.10+ флаг видимости локации обязателен.`,
        );
      }

      const background = item.background;
      let validBackground: SceneBackground | undefined;
      if (
        typeof background !== 'string' ||
        !BACKGROUND_VALUES.has(background)
      ) {
        errors.push(`${at}.background: ожидалось stone-dark | paper | none.`);
      } else {
        validBackground = background as SceneBackground;
      }

      const scenes: PortableLocationScene[] = [];
      if (!Array.isArray(item.scenes)) {
        errors.push(`${at}.scenes: ожидался массив.`);
      } else if (item.scenes.length > SCENE_LIMITS.scenesPerLocation) {
        errors.push(
          `${at}.scenes: больше ${SCENE_LIMITS.scenesPerLocation} сцен.`,
        );
      } else {
        item.scenes.forEach((rawPlacement, placementIndex) => {
          const pAt = `${at}.scenes[${placementIndex}]`;
          if (!isRecord(rawPlacement)) {
            errors.push(`${pAt}: ожидался объект.`);
            return;
          }
          const pStarted = errors.length;
          const sceneIndex = readInteger(
            rawPlacement.sceneIndex,
            `${pAt}.sceneIndex`,
            errors,
            { required: true, min: 0 },
          );
          const x = readInteger(rawPlacement.x, `${pAt}.x`, errors, {
            required: true,
            min: 0,
          });
          const y = readInteger(rawPlacement.y, `${pAt}.y`, errors, {
            required: true,
            min: 0,
          });
          if (errors.length > pStarted) return;
          scenes.push({ sceneIndex: sceneIndex!, x: x!, y: y! });
        });
      }

      if (
        errors.length > started ||
        chapterRef === undefined ||
        grid === undefined ||
        validBackground === undefined
      ) {
        return null;
      }
      return {
        ref: base.ref,
        chapterRef,
        name: base.name,
        order: base.order,
        ...(cols === undefined ? {} : { cols }),
        ...(rows === undefined ? {} : { rows }),
        ...(visibleToPlayers === undefined ? {} : { visibleToPlayers }),
        grid,
        background: validBackground,
        scenes,
      };
    },
  );
}

/**
 * Legacy 5.0: уникальные trim-имена `folder` в порядке первого появления
 * сцен становятся главами, сцены получают `chapterRef`; сцены без папки
 * остаются без родителя. Если сцена уже ссылается на главу, а `chapters` в
 * файле нет, это противоречие: смешивать две модели иерархии нельзя.
 */
export function resolveLegacyChapters(
  entries: readonly LayoutSceneEntry[],
  label: string,
  errors: string[],
): PortableChapter[] {
  const chapters: PortableChapter[] = [];
  if (entries.some((entry) => entry.chapterRef !== undefined)) {
    errors.push(
      `${label}.scenes: chapterRef допустим только вместе с chapters.`,
    );
  }
  const byFolder = new Map<string, PortableChapter>();
  for (const entry of entries) {
    const folder = entry.folder;
    if (
      entry.chapterRef !== undefined ||
      folder === undefined ||
      folder === ''
    ) {
      continue;
    }
    let chapter = byFolder.get(folder);
    if (!chapter) {
      chapter = {
        ref: `chapter${byFolder.size + 1}`,
        name: folder,
        order: byFolder.size,
      };
      byFolder.set(folder, chapter);
      chapters.push(chapter);
    }
    entry.chapterRef = chapter.ref;
  }
  if (byFolder.size > SCENE_LIMITS.chaptersPerParty) {
    errors.push(
      `${label}.scenes: уникальных папок больше ${SCENE_LIMITS.chaptersPerParty} — глав не может быть столько.`,
    );
  }
  return chapters;
}

/**
 * `folder` в файле со структурой — поле прежней версии: иерархию уже задают
 * `chapters`/`locations`, поэтому не угадываем и не теряем молча, а сообщаем.
 */
export function collectFolderWarnings(
  entries: readonly LayoutSceneEntry[],
  warnings: PortableTableWarning[],
): void {
  entries.forEach((entry, index) => {
    if (entry.folder) {
      warnings.push({
        code: 'folder_ignored',
        params: { scene: index + 1, folder: entry.folder },
      });
    }
  });
}

/**
 * Ссылки расстановки: `sceneIndex` в границах сцен, сцена не более чем в
 * одной локации, сцена не одновременно в главе и в локации, `chapterRef`
 * существует. Возвращает карту «индекс сцены → ref локации» для импорта:
 * по ней он понимает, какие сцены создавать с параметрами локации.
 */
export function validateLayoutRefs(input: {
  entries: readonly LayoutSceneEntry[];
  locations: readonly ParsedLocation[];
  chapterRefs: ReadonlySet<string>;
  hasStructure: boolean;
  label: string;
  errors: string[];
}): Map<number, string> {
  const { entries, locations, chapterRefs, hasStructure, label, errors } =
    input;
  const placedBySceneIndex = new Map<number, string>();
  for (const [locationIndex, location] of locations.entries()) {
    for (const [placementIndex, placement] of location.scenes.entries()) {
      const at = `${label}.locations[${locationIndex}].scenes[${placementIndex}]`;
      if (placement.sceneIndex >= entries.length) {
        errors.push(
          `${at}.sceneIndex: сцена #${placement.sceneIndex + 1} вне диапазона (сцен: ${entries.length}).`,
        );
        continue;
      }
      if (placedBySceneIndex.has(placement.sceneIndex)) {
        errors.push(
          `${at}.sceneIndex: сцена #${placement.sceneIndex + 1} уже размещена в «${placedBySceneIndex.get(placement.sceneIndex)}».`,
        );
        continue;
      }
      placedBySceneIndex.set(placement.sceneIndex, location.ref);
    }
  }
  entries.forEach((entry, index) => {
    if (entry.chapterRef === undefined) return;
    if (hasStructure && !chapterRefs.has(entry.chapterRef)) {
      errors.push(
        `${label}.scenes[${index}].chapterRef: неизвестная глава «${entry.chapterRef}».`,
      );
    }
    if (placedBySceneIndex.has(index)) {
      errors.push(
        `${label}.scenes[${index}]: сцена не может быть одновременно в главе и в локации.`,
      );
    }
  });
  return placedBySceneIndex;
}
