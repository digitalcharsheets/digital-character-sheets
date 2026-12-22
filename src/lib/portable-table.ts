// src/lib/portable-table.ts

import {
  isPortalProblemCode,
  sortChapters,
  sortLocations,
  validateSceneLayout,
  type PartyDocTag,
  type PartyGrantKind,
  type PartyGrantMode,
  type PartyLocationCanvas,
  type PartyLocationGrid,
  type PartyNoteView,
  type PartyRecordV1,
  type PartySessionView,
  type PartySettings,
} from '@/lib/parties/shared';
import {
  type SceneBackground,
  type SceneGrid,
  type SceneInitiative,
  type ScenePrimitive,
  type SceneRecord,
  type SceneTexture,
  type SceneToken,
} from '@/lib/scene';

import type { SharePermissions } from './share-permissions';

/**
 * ─── LANDMARK: PORTABLE TABLE ───────────────────────────────────────────────
 * Переносимый стол для `dcs-export` 5.10: только личные данные владельца.
 *
 * Что попадает в файл: имя, описание, редакция, настройки, гранты владельца,
 * заметки мастера, общие документы, журнал, архивность, а также главы, локации
 * и расстановка сцен. Сцена в главе ссылается на неё `chapterRef`; сцена в
 * локации лежит в `locations[].scenes` с индексом в общем списке сцен.
 * Переходы сцены (`portals?`, 5.2) хранят цель индексом в `scenes`, а не
 * серверным `sc_…`: импорт выдаёт сценам новые id и переназначает ссылки.
 * Внутренний `po_…` тоже не переносится — импорт генерирует новые id.
 * Локация (5.3+) несёт свой холст `cols`/`rows`; в 5.0–5.2 этих полей нет, и
 * импорт строит легаси-холст по bbox размещённых сцен. Содержимое сцены —
 * schema v11: `texture` (`off|soft|strong`), примитивы (`arc`, `path`-контуры
 * L/C/A с `fillRule`, `width` любой фигуры, `groupId` и аффинная `matrix`) и
 * токены с необязательным `groupId` (плоские однородные группы) переносятся
 * как есть; `v`/`id`/`rev` сцены и `memberId` токенов в файл не пишутся.
 *
 * Что НЕ попадает никогда: `uid`/`ownerUid`/`archivedBy`, участники и их
 * `m_…`-идентификаторы, чужие гранты, `invite.hash` и display-токены.
 * Поэтому видимость общего документа описывается семантикой
 * `all`/`restricted`, а журнал — фактом участия владельца (`attended`), а не
 * списком member ids: чужая групповая структура — тоже персональные данные.
 *
 * `ref` глав и локаций — короткие стабильные строки внутри файла, а не
 * серверные `ch_…`/`loc_…`: импорт всегда выдаёт новые внутренние id, поэтому
 * переносить чужие id незачем. `folder` в сцену экспорт не пишет: это
 * legacy-поле 5.0, которое разбор превращает в главы (`portable-parse.ts`).
 *
 * Модуль без `fs`, `crypto` и DOM: сервер отдаёт им `?tableId=`, клиент
 * разбирает вложенный стол при импорте, а серверный import-роут валидирует
 * тот же объект. Разбор и проверка вынесены в `transfer/portable-parse.ts`,
 * чтобы форма и валидация не раздували этот файл.
 *
 * ─── END PORTABLE TABLE ─────────────────────────────────────────────────────
 */

export interface PortableTableGrant {
  /** `id` листа на сервере экспорта; при импорте маппится на новый id. */
  characterRef: string;
  mode: PartyGrantMode;
  permissions: SharePermissions;
  kind: PartyGrantKind;
  active: boolean;
  visibleToPlayers: boolean;
}

export interface PortableDoc {
  title: string;
  body: string;
  kind?: 'note' | 'handout';
  tag?: PartyDocTag;
  /**
   * `all` — документ видят все участники; `restricted` — исходно был ограничен
   * списком member ids, которые в файл не переносятся. Импорт ставит `all` и
   * предупреждает (D12).
   */
  visibility?: 'all' | 'restricted';
}

export interface PortableSession {
  title: string;
  /** `YYYY-MM-DD`: дата игры, а не момент записи. */
  date: string;
  recap: string;
  gmNotes?: string;
  /** Участвовал ли владелец; attendance чужих участников не экспортируется. */
  attended: boolean;
  xp?: number;
  loot?: string;
}

/**
 * Токен сцены в файле: без `memberId` — иначе перенос уносил бы внутренние
 * id участников, которых в файле нет. `characterId` остаётся и маппится на
 * новый лист при импорте (NPC мастера), либо отбрасывается, если лист не
 * выгружался (PC игроков).
 */
export type PortableSceneToken = Omit<SceneToken, 'memberId'>;

/** Глава в файле: ссылка, имя и ручной порядок; внутренние id выдаёт импорт. */
export interface PortableChapter {
  /** Уникальная короткая ссылка внутри файла (`chapter1`, …). */
  ref: string;
  name: string;
  /** Ручной порядок в списке мастера; не зависит от порядка сцен. */
  order: number;
}

/** Позиция сцены в локации: индекс в `PortableTable.scenes` и клетки. */
export interface PortableLocationScene {
  /** Индекс сцены в общем списке `scenes`; уникален среди всех локаций. */
  sceneIndex: number;
  x: number;
  y: number;
}

/**
 * Локация в файле: мозаика сцен на фиксированном холсте. `grid`/`background`
 * и холст `cols`/`rows` принадлежат локации, размеры сцен остаются у сцены;
 * каждая размещённая сцена обязана целиком влезать в холст. В 5.3+ холст
 * пишется всегда, в 5.0–5.2 его нет — разбор строит легаси-холст по bbox.
 */
export interface PortableLocation extends PartyLocationCanvas {
  /** Уникальная короткая ссылка внутри файла (`location1`, …). */
  ref: string;
  /** Ссылка на главу из `chapters`; локация вне главы не существует. */
  chapterRef: string;
  name: string;
  /** Ручной порядок в списке мастера; не зависит от `x`/`y`. */
  order: number;
  grid: PartyLocationGrid;
  background: SceneBackground;
  /** 5.10: локация открыта игрокам (композитная карта без токенов). */
  visibleToPlayers: boolean;
  scenes: PortableLocationScene[];
}

/**
 * Переход сцены в файле: цель — индекс в общем массиве `scenes`, а не
 * серверный `sc_…`. `id` не переносится: импорт генерирует новый `po_…`.
 * Цель обязана быть сценой той же локации и не самой сценой; это проверяют
 * разбор файла и сервис при импорте.
 */
export interface PortablePortal {
  /** Индекс сцены-цели в `PortableTable.scenes`. */
  targetSceneIndex: number;
  x: number;
  y: number;
  label?: string;
}

/**
 * Сцена в переносимом столе: id/rev/время и `v` выдаёт сервер при импорте.
 * `texture` обязательна начиная с 5.7 (`off|soft|strong`); при разборе
 * старых форматов 5.0–5.6 без поля она нормализуется в `off`. Примитивы
 * несут поля schema v11 (`arc`, `path`-контуры L/C/A, `fillRule`, `width`
 * любой фигуры, `groupId` и аффинная `matrix`) без потерь; `groupId` токена
 * допустим только с 5.8, а `width` у rect/ellipse/polygon/замкнутой arc —
 * только с 5.9.
 */
export interface PortableScene {
  name: string;
  grid: SceneGrid;
  background: SceneBackground;
  /** Фактура поверхностей сцены (schema v11); старые файлы без поля — `off`. */
  texture: SceneTexture;
  primitives: ScenePrimitive[];
  tokens: PortableSceneToken[];
  visibleToPlayers: boolean;
  /** Одиночная сцена в главе; у сцены в локации отсутствует. */
  chapterRef?: string;
  /**
   * Только legacy-вход 5.0: разбор превращает его в главу и `chapterRef`.
   * Экспорт 5.9 это поле не пишет.
   */
  folder?: string;
  /** Переходы сцены (5.2); только у сцены в локации; отсутствуют, если пусты. */
  portals?: PortablePortal[];
  initiative?: SceneInitiative;
}

export interface PortableTableSettings {
  playersSeeRoster: boolean;
  /** Показывать игрокам чужие PC (по умолчанию скрыты). */
  playersSeeOtherCharacters: boolean;
  /** Показывать вкладку раздаток. */
  playersSeeHandouts: boolean;
  /** Показывать вкладку журнала. */
  playersSeeJournal: boolean;
  defaultGrant: {
    mode: PartyGrantMode;
    permissions: SharePermissions;
  };
}

export interface PortableTable {
  name: string;
  description: string;
  systemId: string;
  settings: PortableTableSettings;
  grants: PortableTableGrant[];
  notes?: PortableDoc[];
  shared?: PortableDoc[];
  journal?: PortableSession[];
  scenes?: PortableScene[];
  /** Главы в порядке мастера; 5.1+ пишет всегда, пустой массив — глав нет. */
  chapters: PortableChapter[];
  /** Локации в порядке мастера; 5.1+ пишет всегда, пустой массив — их нет. */
  locations: PortableLocation[];
  /** Индекс активной сцены в `scenes`; индексы стабильны при переносе. */
  activeSceneIndex?: number;
  archivedAt?: string;
}

/** Данные, из которых собирается переносимый стол (уже прочитаны сервисом). */
export interface PortableTableSource {
  party: PartyRecordV1;
  /** uid того, кто выгружает: должен быть владельцем-мастером. */
  ownerUid: string;
  notes: PartyNoteView[];
  shared: PartyNoteView[];
  journal: PartySessionView[];
  /** Все сцены стола в порядке `listPartyScenes`; `[]` — сцен нет. */
  scenes?: SceneRecord[];
}

export type PortableTableExportErrorCode =
  'owner_only' | 'broken_layout' | 'broken_portal';

export class PortableTableExportError extends Error {
  readonly code: PortableTableExportErrorCode;
  /** Код проблемы раскладки/портала (для лога, не для UI). */
  readonly detail?: string;

  constructor(code: PortableTableExportErrorCode, detail?: string) {
    super(
      code === 'owner_only'
        ? 'Only the table owner can export this table.'
        : code === 'broken_portal'
          ? `The scene portals are broken, export cancelled${detail ? `: ${detail}` : '.'}`
          : `The table layout is broken, export cancelled${detail ? `: ${detail}` : '.'}`,
    );
    this.name = 'PortableTableExportError';
    this.code = code;
    if (detail !== undefined) this.detail = detail;
  }
}

function portableSettings(settings: PartySettings): PortableTableSettings {
  return {
    playersSeeRoster: settings.playersSeeRoster,
    playersSeeOtherCharacters: settings.playersSeeOtherCharacters,
    playersSeeHandouts: settings.playersSeeHandouts,
    playersSeeJournal: settings.playersSeeJournal,
    defaultGrant: {
      mode: settings.defaultGrant.mode,
      permissions: { ...settings.defaultGrant.permissions },
    },
  };
}

function portableDoc(
  doc: PartyNoteView,
  options: { shared: boolean },
): PortableDoc {
  const result: PortableDoc = {
    title: doc.title,
    body: doc.body,
  };
  if (doc.kind) result.kind = doc.kind;
  if (doc.tag) result.tag = doc.tag;
  if (options.shared) {
    result.visibility = doc.visibility === 'all' ? 'all' : 'restricted';
  }
  return result;
}

/**
 * Сцена без id/rev/времени, без `memberId` у токенов и без legacy `folder`.
 * Порталы переводятся в индексы сцен; битая цель — `broken_portal`, а не
 * потеря перехода при экспорте (fail closed).
 */
function portableScene(
  scene: SceneRecord,
  sceneIndexById: ReadonlyMap<string, number>,
  sceneById: ReadonlyMap<string, SceneRecord>,
): PortableScene {
  const result: PortableScene = {
    name: scene.name,
    grid: { ...scene.grid },
    background: scene.background,
    texture: scene.texture,
    primitives: scene.primitives.map((primitive) => ({ ...primitive })),
    tokens: scene.tokens.map((token) => {
      const { memberId: _unused, ...rest } = token;
      return rest;
    }),
    visibleToPlayers: scene.visibleToPlayers,
  };
  if (scene.initiative !== undefined) {
    result.initiative = {
      enabled: scene.initiative.enabled,
      round: scene.initiative.round,
      turnTokenId: scene.initiative.turnTokenId,
      entries: scene.initiative.entries.map((entry) => ({ ...entry })),
    };
  }
  if (scene.portals !== undefined && scene.portals.length > 0) {
    if (scene.locationId === undefined) {
      throw new PortableTableExportError(
        'broken_portal',
        `scene ${scene.id} has portals outside a location`,
      );
    }
    result.portals = scene.portals.map((portal) => {
      const target = sceneById.get(portal.targetSceneId);
      const targetIndex = sceneIndexById.get(portal.targetSceneId);
      if (
        target === undefined ||
        targetIndex === undefined ||
        target.id === scene.id ||
        target.locationId !== scene.locationId
      ) {
        throw new PortableTableExportError(
          'broken_portal',
          `scene ${scene.id} portal ${portal.id} has an invalid target`,
        );
      }
      return {
        targetSceneIndex: targetIndex,
        x: portal.x,
        y: portal.y,
        ...(portal.label === undefined ? {} : { label: portal.label }),
      };
    });
  }
  return result;
}

/** Ссылки глав и локаций: стабильны, пока стабилен порядок мастера. */
function chapterRef(index: number): string {
  return `chapter${index + 1}`;
}

function locationRef(index: number): string {
  return `location${index + 1}`;
}

/**
 * Собрать переносимый стол. Fail closed: не-владелец получает `owner_only`, а
 * повреждённая раскладка (висячая ссылка, конфликт родителей, чужая сетка) —
 * `broken_layout`: экспортировать частично собранную иерархию хуже, чем
 * отказать, потому что импорт воссоздал бы её как «истину» файла.
 */
export function toPortableTable(source: PortableTableSource): PortableTable {
  const { party, ownerUid } = source;
  if (party.ownerUid !== ownerUid)
    throw new PortableTableExportError('owner_only');
  const owner = party.members.find(
    (member) => member.uid === ownerUid && member.role === 'gm',
  );
  if (!owner) throw new PortableTableExportError('owner_only');

  const table: PortableTable = {
    name: party.name,
    description: party.description,
    systemId: party.systemId,
    settings: portableSettings(party.settings),
    grants: party.grants
      .filter((grant) => grant.memberId === owner.id)
      .map((grant) => ({
        characterRef: grant.characterId,
        mode: grant.mode,
        permissions: { ...grant.permissions },
        kind: grant.kind,
        active: grant.active,
        visibleToPlayers: grant.visibleToPlayers,
      })),
    chapters: [],
    locations: [],
  };

  if (source.notes.length > 0) {
    table.notes = source.notes.map((doc) =>
      portableDoc(doc, { shared: false }),
    );
  }
  if (source.shared.length > 0) {
    table.shared = source.shared.map((doc) =>
      portableDoc(doc, { shared: true }),
    );
  }
  if (source.journal.length > 0) {
    table.journal = source.journal.map((session) => {
      const portable: PortableSession = {
        title: session.title,
        date: session.date,
        recap: session.recap,
        attended: session.attendance.includes(owner.id),
      };
      if (session.gmNotes !== undefined) portable.gmNotes = session.gmNotes;
      if (session.xp !== undefined) portable.xp = session.xp;
      if (session.loot !== undefined) portable.loot = session.loot;
      return portable;
    });
  }

  const scenes = source.scenes ?? [];
  // Валидатор — тот же, что у сервиса раскладки: экспорт не должен принимать
  // ссылки, которые рантайм считает битыми.
  const problem = validateSceneLayout({
    chapters: party.chapters,
    locations: party.locations,
    scenes,
  });
  if (problem) {
    // Битая цель портала — отдельный код: оператор понимает, что чинить.
    throw new PortableTableExportError(
      isPortalProblemCode(problem.code) ? 'broken_portal' : 'broken_layout',
      `${problem.code}: ${problem.message}`,
    );
  }

  const sortedChapters = sortChapters(party.chapters);
  const chapterRefById = new Map<string, string>();
  table.chapters = sortedChapters.map((chapter, index) => {
    const ref = chapterRef(index);
    chapterRefById.set(chapter.id, ref);
    return { ref, name: chapter.name, order: chapter.order };
  });

  const sortedLocations = sortLocations(party.locations);
  const locationById = new Map<
    string,
    {
      portable: PortableLocation;
      placements: Map<string, { x: number; y: number }>;
    }
  >();
  table.locations = sortedLocations.map((location, index) => {
    const portable: PortableLocation = {
      ref: locationRef(index),
      chapterRef: chapterRefById.get(location.chapterId) ?? '',
      name: location.name,
      order: location.order,
      cols: location.cols,
      rows: location.rows,
      grid: { unit: location.grid.unit, size: location.grid.size },
      background: location.background,
      visibleToPlayers: location.visibleToPlayers,
      scenes: [],
    };
    locationById.set(location.id, {
      portable,
      placements: new Map(
        location.scenes.map((placement) => [
          placement.sceneId,
          { x: placement.x, y: placement.y },
        ]),
      ),
    });
    return portable;
  });

  if (scenes.length > 0) {
    const sceneIndexById = new Map(
      scenes.map((scene, index) => [scene.id, index]),
    );
    const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
    table.scenes = scenes.map((scene, index) => {
      const portable = portableScene(scene, sceneIndexById, sceneById);
      if (scene.chapterId !== undefined) {
        portable.chapterRef = chapterRefById.get(scene.chapterId) ?? '';
      } else if (scene.locationId !== undefined) {
        const location = locationById.get(scene.locationId);
        const placement = location?.placements.get(scene.id);
        if (!location || !placement) {
          // validateSceneLayout уже отсеял это; страховка от рассинхрона
          // между сценами и `location.scenes` в памяти.
          throw new PortableTableExportError(
            'broken_layout',
            `scene ${scene.id} is missing its placement`,
          );
        }
        location.portable.scenes.push({
          sceneIndex: index,
          x: placement.x,
          y: placement.y,
        });
      }
      return portable;
    });
    const activeIndex = scenes.findIndex(
      (scene) => scene.id === party.activeSceneId,
    );
    if (activeIndex >= 0) table.activeSceneIndex = activeIndex;
  }
  if (party.archivedAt) table.archivedAt = party.archivedAt;
  return table;
}

/** Машинный код предупреждения: текст подставляет UI через i18n. */
export type PortableTableWarningCode =
  'unknown_field' | 'scenes_unsupported' | 'folder_ignored';

export interface PortableTableWarning {
  code: PortableTableWarningCode;
  params?: Record<string, string | number>;
}

export interface PortableTableParseResult {
  ok: boolean;
  table?: PortableTable;
  errors: string[];
  warnings: PortableTableWarning[];
}

export { parsePortableTable } from './transfer/portable-parse';
