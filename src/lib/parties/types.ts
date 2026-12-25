import type { PartySummaryData, PartySummaryFact } from '@/games/types';
import type {
  SceneBackground,
  SceneGrid,
  ScenePrimitive,
  SceneTexture,
  SceneTokenKind,
  SceneTokenSize,
} from '@/lib/scene';
import type { SharePermissions } from '@/lib/share-permissions';

/**
 * Публичные типы партии: то, что можно отдать клиенту.
 *
 * Здесь нет uid: участник описывается `member.id`, а соответствие
 * `member.id → uid` остаётся на сервере (`record.ts`). Так ответ API не может
 * случайно вынести идентификаторы аккаунтов, и это проверяется тестом по
 * `JSON.stringify(response)`.
 *
 * `SharePermissions` переиспользуется без нового формата: грант на лист и
 * гостевая ссылка закрывают одни и те же необязательные разделы.
 */

/**
 * Состояние ТВ-ссылки стола для панели мастера. `active` — экран сейчас
 * открывается; `state` называет причину, когда это не так: ссылки нет
 * (`none`), истёк срок (`expired`), стол в архиве (`archived`), владелец
 * заблокирован (`blocked`) или секрет инстанса сменился (`stale`: по старой
 * ссылке экран ещё работает, но адрес не восстановить).
 */
export type DisplayLinkState =
  'none' | 'active' | 'stale' | 'expired' | 'archived' | 'blocked';

/** Роль участника стола; владелец — это `gm` с `uid === ownerUid`. */
export type PartyRole = 'gm' | 'player';

/**
 * Насколько полный лист видит мастер: `sheet` — целиком (после фильтра
 * `permissions`), `summary` — только визитку.
 */
export type PartyGrantMode = 'sheet' | 'summary';

/**
 * `pc` — лист игрока, `npc` — лист самого мастера. Разные права: NPC виден
 * игрокам только при `visibleToPlayers`.
 */
export type PartyGrantKind = 'pc' | 'npc';

/** Что получает игрок по новому гранту, если мастер задал значение по умолчанию. */
export interface PartyDefaultGrant {
  mode: PartyGrantMode;
  permissions: SharePermissions;
}

/**
 * Настройки партии. Отсутствующие в `party.json` поля читаются с дефолтами:
 * они необязательны в текущей схеме.
 *
 * `playersSeeRoster` скрывает состав (имена участников), `playersSeeHandouts`
 * и `playersSeeJournal` — вкладки раздаток и журнала; заметки мастера игроку
 * не отдаются никогда. `playersSeeOtherCharacters` показывает в ростере
 * карточки чужих PC — только витрину, полный лист по-прежнему закрыт.
 */
export interface PartySettings {
  playersSeeRoster: boolean;
  playersSeeOtherCharacters: boolean;
  playersSeeHandouts: boolean;
  playersSeeJournal: boolean;
  defaultGrant: PartyDefaultGrant;
}

/** Связь листа со столом для владельца листа (без uid и чужих столов). */
export interface CharacterPartyLink {
  id: string;
  name: string;
  description: string;
  systemId: string;
  role: PartyRole;
  archivedAt: string | null;
  /** Грант этого листа выбран в столе как «Мой персонаж». */
  active: boolean;
  mode: PartyGrantMode;
  kind: PartyGrantKind;
}

/**
 * Ответ `GET /api/characters/:id/parties`. `activeCount` и `limit` — данные
 * для предупреждения multi-table: один лист в нескольких столах меняется
 * одновременно, и UI должен это показать.
 */
export interface CharacterPartiesView {
  parties: CharacterPartyLink[];
  activeCount: number;
  limit: number;
}

/** Участник для ответа API: вместо uid — только `id` участника. */
export interface PartyMemberView {
  id: string;
  displayName: string;
  /** Цвет иконки: тот же, что у профиля (считается из логина на сервере). */
  color: string;
  role: PartyRole;
  joinedAt: string;
  /**
   * Участник — сам спрашивающий. Позволяет отличить «Мой персонаж» от чужого
   * листа без uid: клиент не знает и не должен знать uid аккаунта.
   * В детальной карточке всегда `true`/`false`; в других ответах может
   * отсутствовать.
   */
  self?: boolean;
}

/** Грант для ответа API; содержит только id участника и листа. */
export interface PartyGrantView {
  id: string;
  memberId: string;
  characterId: string;
  mode: PartyGrantMode;
  permissions: SharePermissions;
  kind: PartyGrantKind;
  active: boolean;
  visibleToPlayers: boolean;
  updatedAt: string;
}

/**
 * Партия для списка «мои столы». uid, логins и чужие гранты сюда не входят:
 * роль — роль спрашивающего, счётчики — только числа.
 */
export interface PartyView {
  id: string;
  name: string;
  description: string;
  systemId: string;
  role: PartyRole;
  createdAt: string;
  updatedAt: string;
  rev: number;
  grantsRev: number;
  archivedAt: string | null;
  memberCount: number;
  grantCount: number;
  activeGrantCount: number;
  /**
   * Дата последней сессии журнала (`YYYY-MM-DD`) или `null`, если сессий ещё
   * нет. Считается по `journal.json`, а не по `updatedAt`: правка названия
   * стола не должна выглядеть как сыгранная сессия, а запись журнала не
   * двигает ревизию партии.
   */
  lastSessionAt: string | null;
  settings: PartySettings;
}

/** Визитка листа в ростере: без полного листа и без uid владельца. */
export interface RosterEntryView {
  memberId: string;
  /** Цвет иконки участника (для токенов PC в редакторе). */
  memberColor: string;
  memberName: string;
  characterId: string;
  characterName: string | null;
  systemId: string;
  mode: PartyGrantMode;
  kind: PartyGrantKind;
  active: boolean;
  /** Лист удалён/архивирован или владелец заблокирован — карточка без данных. */
  available: boolean;
  /**
   * Витрина листа от плагина (HP/AC, раны, состояния). Есть только при
   * `mode: 'sheet'` и доступном листе: визитка `summary` её не раскрывает.
   */
  summary?: PartySummaryData;
  updatedAt: string;
}

/** Ростер стола: состав и визитки, отфильтрованные матрицей доступа. */
export interface PartyRosterView {
  members: PartyMemberView[];
  characters: RosterEntryView[];
}

/** Теги документа мастера/раздатки; неизвестный тег не принимается. */
export type PartyDocTag = 'prep' | 'npc' | 'location' | 'secret' | 'other';

/**
 * Полный набор тегов документа. Экспорт v4 проверяет теги по этому же списку,
 * поэтому он живёт рядом с типом, а не в серверном `docs.ts`: модуль
 * `portable-table.ts` обязан оставаться чистым (без fs).
 */
export const PARTY_DOC_TAGS: readonly PartyDocTag[] = [
  'prep',
  'npc',
  'location',
  'secret',
  'other',
];

/**
 * Документ для ответа API. `visibility` есть только у общих документов:
 * `'all'` или id участников; заметки мастера игроку не отдаются вовсе.
 */
export interface PartyNoteView {
  id: string;
  title: string;
  body: string;
  kind: 'note' | 'handout';
  tag?: PartyDocTag;
  visibility?: 'all' | string[];
  createdAt: string;
  updatedAt: string;
  rev: number;
}

/**
 * Сессия журнала. `gmNotes` присутствует только в ответе мастера; player
 * payload собирается allowlist-ом и поля не содержит (не `undefined`).
 */
export interface PartySessionView {
  id: string;
  title: string;
  date: string;
  recap: string;
  gmNotes?: string;
  attendance: string[];
  xp?: number;
  loot?: string;
  updatedAt: string;
  rev: number;
}

// ── экран стола (display link, P4) ─────────────────────────────────────────
// Публичный payload собирается allowlist-ом: uid, заметки, полные листы,
// скрытые токены и `showHp: false` сюда не попадают. Виталии — витрина
// плагина (`partySummary`), а не поля листа.

export interface DisplayVitalView {
  id: string;
  /** Ключ словаря редакции: переводит клиент, а не сервер. */
  labelKey: string;
  value: string;
  /**
   * Здоровье по контракту плагина (`partySummary.healthVitalId`): из него
   * строятся полоса и кольцо. Выставляет сервер, клиент не угадывает по id.
   */
  isHealth?: boolean;
}

export interface DisplayConditionView {
  id: string;
  labelKey: string;
  value?: string;
  tone?: 'success' | 'warning' | 'destructive' | 'info' | 'secondary';
  /** Полный перечень для `title`; поле не переводится. */
  title?: string;
}

/** Карточка персонажа игрока на экране: виталии без полного листа. */
export interface DisplayPartyCardView {
  memberId: string;
  /** Один участник может иметь несколько листов: пара уникальна для ключа. */
  characterId: string;
  memberName: string;
  /** Цвет иконки как в профиле (seed — логин). */
  color?: string;
  characterName: string;
  subtitleKey?: string;
  subtitleValues?: Record<string, string | number>;
  /** Переводимые факты подзаголовка (бэкграунд, роль, ранг). */
  subtitleParts?: readonly PartySummaryFact[];
  vitals: DisplayVitalView[];
  conditions?: DisplayConditionView[];
}

/** Токен на экране: только видимые, HP — только при `showHp`. */
export interface DisplayTokenView {
  id: string;
  kind: SceneTokenKind;
  /** Для PC: участник стола, чтобы подсветить его карточку на экране. */
  memberId?: string;
  /** Цвет PC-токена как в профиле; у NPC/врага цвет задаёт вид. */
  color?: string;
  label: string;
  x: number;
  y: number;
  size: SceneTokenSize;
  showHp: boolean;
  /** Прозрачность токена, если задана в сцене. */
  opacity?: number;
  characterName?: string;
  vitals?: DisplayVitalView[];
  conditions?: DisplayConditionView[];
}

export interface DisplaySceneView {
  id: string;
  name: string;
  grid: SceneGrid;
  background: SceneBackground;
  /** Фактура поверхностей; `off` — вид без фактур. */
  texture: SceneTexture;
  primitives: ScenePrimitive[];
  /** Только видимые токены: фильтр выполнен на сервере. */
  tokens: DisplayTokenView[];
  rev: number;
}

export interface DisplayInitiativeEntryView {
  tokenId: string;
  value: number;
}

export interface DisplayInitiativeView {
  round: number;
  turnTokenId: string | null;
  entries: DisplayInitiativeEntryView[];
}

export interface DisplayPartyView {
  name: string;
  systemId: string;
  /** Дата последней сессии журнала (`YYYY-MM-DD`) или `null`. */
  lastSessionAt: string | null;
}

/** Вид ТВ-экрана: плоская карта, «скос» или изометрическая диорама. */
export type DisplayViewMode = 'flat' | 'skew' | 'diorama';

/** Полный публичный ответ `GET /api/display/<token>`. */
export interface DisplayPayload {
  party: DisplayPartyView;
  scene: DisplaySceneView | null;
  partyCards: DisplayPartyCardView[];
  initiative: DisplayInitiativeView | null;
  /**
   * Переопределение вида ТВ от ГМ на текущую сессию ведения (`null` — ТВ
   * решает само). Не хранится в данных стола; сбрасывается ГМ, рестартом или
   * TTL; изменение входит в ETag, поэтому ТВ получает его опросом.
   */
  view: DisplayViewMode | null;
}
