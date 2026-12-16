import { PARTY_LIMITS } from '@/lib/parties/shared';
import {
  SCENE_LIMITS,
  type SceneBackground,
  type SceneGrid,
  type SceneInitiative,
  type ScenePrimitive,
} from '@/lib/scene';

import type {
  PortableChapter,
  PortableDoc,
  PortableLocation,
  PortablePortal,
  PortableScene,
  PortableSceneToken,
  PortableSession,
  PortableTable,
  PortableTableGrant,
  PortableTableParseResult,
  PortableTableWarning,
} from '../portable-table';
import {
  collectFolderWarnings,
  parseChapters,
  parseLocations,
  resolveLegacyChapters,
  validateLayoutRefs,
  type LayoutSceneEntry,
} from './portable-layout-parse';
import {
  isRecord,
  parseDoc,
  parseGrant,
  parseSession,
  parseSettings,
  readIsoDate,
  readRef,
  readText,
} from './portable-parse-fields';

/**
 * ─── LANDMARK: PORTABLE PARSE ───────────────────────────────────────────────
 * Разбор и проверка переносимого стола (`dcs-export` 5.2). Вынесено из
 * `portable-table.ts`: там осталась форма и сборка, здесь — allowlist-чтение
 * файла, сцены и сборка канонического результата. Чтение полей — в
 * `portable-parse-fields.ts`, главы/локации/расстановка — в
 * `portable-layout-parse.ts`.
 *
 * Канонический результат всегда содержит `chapters` и `locations` (пустые
 * массивы, если структуры нет). Legacy 5.0 без `chapters`/`locations`
 * разбирается по сценам: `folder` (обрезанный, уникальный, в порядке первого
 * появления) становится главой, а сцена получает `chapterRef`; `folder` в
 * результат не попадает. Если структура в файле уже есть, `folder` — лишнее
 * поле и даёт warning `folder_ignored`, а не тихую потерю.
 *
 * Порталы 5.2: цель — индекс в `scenes` в границах, не сама сцена и сцена
 * той же локации; `id` и серверные `sc_…` в файле не хранятся.
 *
 * Здесь проверяется форма и ссылки; непересечение, общую сетку/фон и
 * ограничения сервиса окончательно проверяет `createPartyScene`/`placeScene`
 * при импорте (и `validateSceneLayout` при экспорте). Поэтому файл с
 * пересечением или чужой сеткой не отвергается целиком: импорт создаёт сцену
 * и сообщает, что не смог разместить её в локации.
 */

const TABLE_KEYS = new Set([
  'name',
  'description',
  'systemId',
  'settings',
  'grants',
  'notes',
  'shared',
  'journal',
  'scenes',
  'chapters',
  'locations',
  'activeSceneIndex',
  'archivedAt',
]);

interface ParsedSceneEntry extends LayoutSceneEntry {
  scene: PortableScene;
}

/** Координата портала: число >= 0 с точным шагом 0.5; верхнюю границу сетки сверит сервис. */
function isPortalCoordinate(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    Number.isInteger(value * 2)
  );
}

/**
 * Сцена из файла: проверяем конверт и структуру, а содержимое (геометрия,
 * токены, инициатива) окончательно валидирует серверный сервис сцен при
 * импорте. Здесь важно не потерять поля и не пропустить `memberId`.
 */
function parseScene(
  raw: unknown,
  label: string,
  errors: string[],
): ParsedSceneEntry | null {
  const started = errors.length;
  if (!isRecord(raw)) {
    errors.push(`${label}: ожидался объект.`);
    return null;
  }
  const name = readText(
    raw.name,
    `${label}.name`,
    SCENE_LIMITS.nameChars,
    errors,
    {
      required: true,
    },
  );
  if (!isRecord(raw.grid)) errors.push(`${label}.grid: ожидался объект.`);
  if (typeof raw.background !== 'string') {
    errors.push(`${label}.background: ожидалась строка.`);
  }
  if (!Array.isArray(raw.primitives)) {
    errors.push(`${label}.primitives: ожидался массив.`);
  }
  if (!Array.isArray(raw.tokens)) {
    errors.push(`${label}.tokens: ожидался массив.`);
  }
  if (
    raw.visibleToPlayers !== undefined &&
    typeof raw.visibleToPlayers !== 'boolean'
  ) {
    errors.push(`${label}.visibleToPlayers: ожидалось true | false.`);
  }
  let chapterRef: string | undefined;
  if (raw.chapterRef !== undefined) {
    chapterRef = readRef(raw.chapterRef, `${label}.chapterRef`, errors);
  }
  // Legacy 5.0: имя папки ограничено именем главы, потому что станет им.
  let folder: string | undefined;
  if (raw.folder !== undefined) {
    folder = readText(
      raw.folder,
      `${label}.folder`,
      SCENE_LIMITS.chapterNameChars,
      errors,
    );
  }
  // Порталы 5.2: форма и координаты; ссылки на индексы сцен (границы, та же
  // локация, не сама сцена) проверяются в `parsePortableTable`, когда известны
  // все сцены и расстановка.
  let portals: PortablePortal[] | undefined;
  if (raw.portals !== undefined) {
    if (!Array.isArray(raw.portals)) {
      errors.push(`${label}.portals: ожидался массив.`);
    } else if (raw.portals.length > SCENE_LIMITS.portalsPerScene) {
      errors.push(
        `${label}.portals: больше ${SCENE_LIMITS.portalsPerScene} переходов.`,
      );
    } else {
      portals = [];
      raw.portals.forEach((rawPortal, portalIndex) => {
        const at = `${label}.portals[${portalIndex}]`;
        if (!isRecord(rawPortal)) {
          errors.push(`${at}: ожидался объект.`);
          return;
        }
        const portalStarted = errors.length;
        const targetSceneIndex = rawPortal.targetSceneIndex;
        if (
          typeof targetSceneIndex !== 'number' ||
          !Number.isInteger(targetSceneIndex) ||
          targetSceneIndex < 0
        ) {
          errors.push(
            `${at}.targetSceneIndex: ожидался неотрицательный индекс сцены.`,
          );
        }
        if (!isPortalCoordinate(rawPortal.x)) {
          errors.push(`${at}.x: ожидалось число >= 0 с шагом 0.5.`);
        }
        if (!isPortalCoordinate(rawPortal.y)) {
          errors.push(`${at}.y: ожидалось число >= 0 с шагом 0.5.`);
        }
        let portalLabel: string | undefined;
        if (rawPortal.label !== undefined) {
          portalLabel = readText(
            rawPortal.label,
            `${at}.label`,
            SCENE_LIMITS.labelChars,
            errors,
            { required: true },
          );
        }
        if (errors.length > portalStarted) return;
        portals!.push({
          targetSceneIndex: targetSceneIndex as number,
          x: rawPortal.x as number,
          y: rawPortal.y as number,
          ...(portalLabel === undefined ? {} : { label: portalLabel }),
        });
      });
    }
  }
  if (errors.length > started) return null;

  const tokens = (raw.tokens as unknown[]).flatMap((token) => {
    if (!isRecord(token)) {
      errors.push(`${label}.tokens: элемент не объект.`);
      return [];
    }
    // `memberId` не переносим: состав стола в файл не входит.
    const { memberId: _unused, ...rest } = token;
    return [rest as PortableSceneToken];
  });

  const scene: PortableScene = {
    name: name as string,
    grid: raw.grid as SceneGrid,
    background: raw.background as SceneBackground,
    primitives: raw.primitives as ScenePrimitive[],
    tokens,
    visibleToPlayers: raw.visibleToPlayers === true,
    ...(portals === undefined || portals.length === 0 ? {} : { portals }),
    ...(raw.initiative === undefined
      ? {}
      : { initiative: raw.initiative as SceneInitiative }),
  };
  const entry: ParsedSceneEntry = { scene };
  if (chapterRef !== undefined) entry.chapterRef = chapterRef;
  if (folder !== undefined) entry.folder = folder;
  return entry;
}

/**
 * Разобрать и проверить переносимый стол из файла. Возвращает либо
 * канонический объект (лишние поля отброшены), либо список ошибок; молчаливой
 * потери данных нет — неизвестные поля дают warning, legacy `folder`
 * превращается в главу или (если структура уже есть) даёт `folder_ignored`.
 */
export function parsePortableTable(
  raw: unknown,
  label = 'Стол',
): PortableTableParseResult {
  if (!isRecord(raw)) {
    return { ok: false, errors: [`${label}: ожидался объект.`], warnings: [] };
  }

  const errors: string[] = [];
  const warnings: PortableTableWarning[] = [];

  for (const key of Object.keys(raw)) {
    if (TABLE_KEYS.has(key)) continue;
    warnings.push({ code: 'unknown_field', params: { field: key } });
  }

  const name = readText(
    raw.name,
    `${label}.name`,
    PARTY_LIMITS.nameChars,
    errors,
    {
      required: true,
    },
  );
  const description =
    readText(
      raw.description,
      `${label}.description`,
      PARTY_LIMITS.descriptionChars,
      errors,
    ) ?? '';
  const systemId = readText(raw.systemId, `${label}.systemId`, 64, errors, {
    required: true,
  });
  const settings = parseSettings(raw.settings, `${label}.settings`, errors);

  const grants: PortableTableGrant[] = [];
  if (raw.grants !== undefined) {
    if (!Array.isArray(raw.grants)) {
      errors.push(`${label}.grants: ожидался массив.`);
    } else if (raw.grants.length > PARTY_LIMITS.grantsPerParty) {
      errors.push(
        `${label}.grants: больше ${PARTY_LIMITS.grantsPerParty} штук.`,
      );
    } else {
      raw.grants.forEach((grant, index) => {
        const parsed = parseGrant(grant, `${label}.grants[${index}]`, errors);
        if (parsed) grants.push(parsed);
      });
    }
  }

  const parseDocList = (
    value: unknown,
    field: 'notes' | 'shared',
    shared: boolean,
    limit: number,
  ): PortableDoc[] | undefined => {
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) {
      errors.push(`${label}.${field}: ожидался массив.`);
      return undefined;
    }
    if (value.length > limit) {
      errors.push(`${label}.${field}: больше ${limit} документов.`);
      return undefined;
    }
    const docs: PortableDoc[] = [];
    value.forEach((doc, index) => {
      const parsed = parseDoc(doc, `${label}.${field}[${index}]`, errors, {
        shared,
      });
      if (parsed) docs.push(parsed);
    });
    return docs;
  };

  const notes = parseDocList(
    raw.notes,
    'notes',
    false,
    PARTY_LIMITS.documentsPerFile,
  );
  const shared = parseDocList(
    raw.shared,
    'shared',
    true,
    PARTY_LIMITS.documentsPerFile,
  );

  let journal: PortableSession[] | undefined;
  if (raw.journal !== undefined) {
    if (!Array.isArray(raw.journal)) {
      errors.push(`${label}.journal: ожидался массив.`);
    } else if (raw.journal.length > PARTY_LIMITS.sessionsPerJournal) {
      errors.push(
        `${label}.journal: больше ${PARTY_LIMITS.sessionsPerJournal} сессий.`,
      );
    } else {
      journal = [];
      raw.journal.forEach((session, index) => {
        const parsed = parseSession(
          session,
          `${label}.journal[${index}]`,
          errors,
        );
        if (parsed) journal!.push(parsed);
      });
    }
  }

  // Структура 5.1: `chapters`/`locations` присутствуют в файле. Если нет —
  // это legacy 5.0, где иерархию несёт только `folder` сцен.
  const hasStructure =
    raw.chapters !== undefined || raw.locations !== undefined;
  const chapters: PortableChapter[] = [];
  const takenRefs = new Set<string>();
  if (raw.chapters !== undefined) {
    chapters.push(...parseChapters(raw.chapters, `${label}.chapters`, errors));
    for (const chapter of chapters) takenRefs.add(chapter.ref);
  }
  const chapterRefs = new Set(chapters.map((chapter) => chapter.ref));
  const locations: PortableLocation[] =
    raw.locations === undefined
      ? []
      : parseLocations(
          raw.locations,
          `${label}.locations`,
          errors,
          chapterRefs,
          takenRefs,
        );

  let entries: ParsedSceneEntry[] | undefined;
  if (raw.scenes !== undefined) {
    if (!Array.isArray(raw.scenes)) {
      errors.push(`${label}.scenes: ожидался массив.`);
    } else if (raw.scenes.length > SCENE_LIMITS.scenesPerParty) {
      errors.push(
        `${label}.scenes: больше ${SCENE_LIMITS.scenesPerParty} штук.`,
      );
    } else {
      entries = [];
      raw.scenes.forEach((scene, index) => {
        const parsed = parseScene(scene, `${label}.scenes[${index}]`, errors);
        if (parsed) entries!.push(parsed);
      });
    }
  }
  const sceneCount = entries?.length ?? 0;

  const finalChapters = [...chapters];
  if (entries) {
    if (hasStructure) {
      collectFolderWarnings(entries, warnings);
    } else {
      finalChapters.push(...resolveLegacyChapters(entries, label, errors));
    }
  }
  const placedBySceneIndex = validateLayoutRefs({
    entries: entries ?? [],
    locations,
    chapterRefs: new Set(finalChapters.map((chapter) => chapter.ref)),
    hasStructure,
    label,
    errors,
  });

  // Порталы 5.2: цель в границах, не сама сцена и сцена той же локации.
  // Проверяем после расстановки: только она знает, к какой локации относится
  // сцена. Битые ссылки — ошибка файла, а не тихая потеря перехода.
  if (entries) {
    entries.forEach((entry, sceneIndex) => {
      const portals = entry.scene.portals;
      if (!portals || portals.length === 0) return;
      const at = `${label}.scenes[${sceneIndex}].portals`;
      const sourceLocation = placedBySceneIndex.get(sceneIndex);
      if (sourceLocation === undefined) {
        errors.push(
          `${at}: переходы допустимы только у сцены в локации (сцена #${sceneIndex + 1} не размещена).`,
        );
        return;
      }
      portals.forEach((portal, portalIndex) => {
        const pAt = `${at}[${portalIndex}]`;
        if (portal.targetSceneIndex >= entries.length) {
          errors.push(
            `${pAt}.targetSceneIndex: сцена #${portal.targetSceneIndex + 1} вне диапазона (сцен: ${entries.length}).`,
          );
          return;
        }
        if (portal.targetSceneIndex === sceneIndex) {
          errors.push(
            `${pAt}.targetSceneIndex: цель не может быть самой сценой.`,
          );
          return;
        }
        const targetLocation = placedBySceneIndex.get(portal.targetSceneIndex);
        if (targetLocation !== sourceLocation) {
          errors.push(
            `${pAt}.targetSceneIndex: цель должна быть сценой той же локации «${sourceLocation}».`,
          );
        }
      });
    });
  }

  let activeSceneIndex: number | undefined;
  if (raw.activeSceneIndex !== undefined) {
    if (
      typeof raw.activeSceneIndex !== 'number' ||
      !Number.isInteger(raw.activeSceneIndex) ||
      raw.activeSceneIndex < 0
    ) {
      errors.push(`${label}.activeSceneIndex: ожидался индекс сцены.`);
    } else if (raw.activeSceneIndex >= sceneCount) {
      errors.push(
        `${label}.activeSceneIndex: сцена #${raw.activeSceneIndex + 1} вне диапазона (сцен: ${sceneCount}).`,
      );
    } else {
      activeSceneIndex = raw.activeSceneIndex;
    }
  }

  let archivedAt: string | undefined;
  if (raw.archivedAt !== undefined) {
    archivedAt = readIsoDate(raw.archivedAt, `${label}.archivedAt`, errors);
  }

  if (errors.length > 0) return { ok: false, errors, warnings };

  const table: PortableTable = {
    name: name as string,
    description,
    systemId: systemId as string,
    settings,
    grants,
    chapters: finalChapters,
    locations,
  };
  if (notes) table.notes = notes;
  if (shared) table.shared = shared;
  if (journal) table.journal = journal;
  if (entries) {
    table.scenes = entries.map((entry) => {
      const scene: PortableScene = { ...entry.scene };
      if (entry.chapterRef !== undefined) scene.chapterRef = entry.chapterRef;
      return scene;
    });
  }
  if (activeSceneIndex !== undefined) table.activeSceneIndex = activeSceneIndex;
  if (archivedAt) table.archivedAt = archivedAt;
  return { ok: true, table, errors: [], warnings };
}
