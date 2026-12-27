import { newScenePrimitiveId, newSceneTokenId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from './limits';
import {
  SCENE_SCHEMA_VERSION,
  type SceneBackground,
  type SceneGrid,
  type ScenePoint,
  type ScenePrimitive,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneTexture,
  type SceneToken,
  type SceneWallMode,
} from './model';
import { remapCopiedGroupIds } from './ops/group-membership';
import {
  parseSceneValue,
  ScenePayloadError,
  upgradeSceneV11,
} from './validation';

/**
 * ─── LANDMARK: SCENE TEMPLATES ────────────────────────────────────────────
 * Встроенные пресеты сцены (G5.3): готовая карта, из которой мастер создаёт
 * новую сцену. Шаблон — это **содержимое**, а не запись: у него нет id сцены,
 * порталов, инициативы и ссылок на листы/участников. Создание сцены идёт
 * двумя шагами существующего API: `POST /scenes` (`name`/`grid`/`background`/
 * `texture`), затем `PATCH` (`primitives`/`tokens`). Поэтому
 * `instantiateSceneTemplate` возвращает именно то, что нужно этим двум
 * запросам, и каждый вызов выдаёт новые `sp_…`/`tk_…`/`grp_…`.
 *
 * Шаблоны не заменяют серверную валидацию: `parseTemplateContent` прогоняет
 * содержимое через строгий `parseSceneValue` на пробной сцене (id/rev/даты
 * фиксированы), поэтому встроенный пресет и пользовательский шаблон из
 * localStorage проверяются одними правилами v11. Порталов, инициативы и
 * групп токенов в содержимом нет: токены пресетов — «несвязанные» (NPC/враг
 * с ручными виталиями), их можно удалить или привязать к листам уже в сцене;
 * группы примитивов шаблон сохраняет (с новыми id при материализации).
 *
 * ID пресетов стабильны (по ним UI выбирает и локализует подпись); заголовки
 * и описания — контент-подсказки на русском, их можно показывать как есть
 * или подменять i18n-строкой по `id`.
 */

/** Стабильные id встроенных пресетов (порядок = порядок в UI). */
export const SCENE_TEMPLATE_IDS = [
  'empty',
  'room',
  'corridor',
  'arena',
  'camp',
] as const;

export type SceneTemplateId = (typeof SCENE_TEMPLATE_IDS)[number];

/** Содержимое шаблона: то, что переносится в новую сцену без ссылок наружу. */
export interface SceneTemplateContent {
  grid: SceneGrid;
  background: SceneBackground;
  texture: SceneTexture;
  primitives: ScenePrimitive[];
  tokens: SceneToken[];
}

/** Встроенный пресет: содержимое + подсказки для диалога создания. */
export interface SceneTemplate extends SceneTemplateContent {
  id: SceneTemplateId;
  /** Предлагаемое имя сцены (и подпись пресета в списке). */
  title: string;
  /** Короткое описание для карточки пресета. */
  description: string;
}

/**
 * Готовое тело для создания сцены из шаблона: `name`/`grid`/`background`/
 * `texture` уходят в `POST /scenes`, `primitives`/`tokens` — в следующий
 * `PATCH`. Поля совпадают с `ScenePatch`, поэтому лишнего фильтровать не надо.
 */
export interface SceneTemplatePayload extends SceneTemplateContent {
  name: string;
}

/** Ошибка шаблона: неизвестный id, имя/описание вне лимита или битое содержимое. */
export type SceneTemplateErrorCode =
  | 'unknown-template'
  | 'invalid-id'
  | 'invalid-name'
  | 'invalid-description'
  | 'invalid-content';

export class SceneTemplateError extends Error {
  readonly code: SceneTemplateErrorCode;

  constructor(code: SceneTemplateErrorCode, message: string) {
    super(message);
    this.name = 'SceneTemplateError';
    this.code = code;
  }
}

const GRID_24x16: SceneGrid = { cols: 24, rows: 16, unit: 'ft', size: 5 };
const GRID_24x8: SceneGrid = { cols: 24, rows: 8, unit: 'ft', size: 5 };
const GRID_24x24: SceneGrid = { cols: 24, rows: 24, unit: 'ft', size: 5 };

/** Статический id пресета: `sp_`/`tk_`/`grp_` + 10 Crockford-символов. */
function sid(index: number): string {
  return `sp_${String(index).padStart(10, '0')}`;
}

function tid(index: number): string {
  return `tk_${String(index).padStart(10, '0')}`;
}

function gid(index: number): string {
  return `grp_${String(index).padStart(10, '0')}`;
}

interface ShapeExtras {
  label?: string;
  dash?: boolean;
  groupId?: string;
  wallMode?: SceneWallMode;
}

type ShapeGeometry =
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { kind: 'polygon'; points: ScenePoint[]; holes?: ScenePoint[][] }
  | { kind: 'polyline'; points: ScenePoint[]; width?: number };

function shape(
  id: string,
  role: ScenePrimitiveRole,
  geometry: ShapeGeometry,
  extras: ShapeExtras = {},
): ScenePrimitive {
  return {
    id,
    role,
    opacity: 1,
    ...geometry,
    ...extras,
  } as ScenePrimitive;
}

function label(
  id: string,
  x: number,
  y: number,
  text: string,
  size = 1.5,
): ScenePrimitive {
  return { id, kind: 'label', x, y, text, opacity: 1, size };
}

function npcToken(
  id: string,
  x: number,
  y: number,
  tokenLabel: string,
  current: number,
  max: number,
  size: SceneToken['size'] = 1,
): SceneToken {
  return {
    id,
    kind: 'npc',
    label: tokenLabel,
    x,
    y,
    size,
    visible: true,
    showHp: true,
    manualVitals: { current, max },
  };
}

/**
 * «Пустая»: дефолтная сетка 24×16 и пустые массивы. Нужна, чтобы выбор
 * пресета был явным и не отличался от создания сцены без шаблона.
 */
function emptyTemplate(): SceneTemplateContent {
  return {
    grid: { ...GRID_24x16 },
    background: 'stone-dark',
    texture: 'off',
    primitives: [],
    tokens: [],
  };
}

/**
 * «Комната / зал»: зал 22×14 в стенах, дверь в нижней стене — реальный
 * проём между двумя area-сегментами, две колонны (wall-эллипсы) и круглый
 * стол. Стены и колонны — плоские группы (по 5 и 2 участника), чтобы пресет
 * сразу показывал групповое выделение/перемещение.
 */
function roomTemplate(): SceneTemplateContent {
  const walls = gid(1);
  const pillars = gid(2);
  return {
    grid: { ...GRID_24x16 },
    background: 'stone-dark',
    texture: 'soft',
    primitives: [
      shape(
        sid(1),
        'floor',
        { kind: 'rect', x: 1, y: 1, w: 22, h: 14 },
        {
          label: 'Зал',
        },
      ),
      shape(
        sid(2),
        'wall',
        { kind: 'rect', x: 1, y: 1, w: 22, h: 0.5 },
        {
          groupId: walls,
          wallMode: 'area',
        },
      ),
      shape(
        sid(3),
        'wall',
        { kind: 'rect', x: 1, y: 14.5, w: 10.5, h: 0.5 },
        {
          groupId: walls,
          wallMode: 'area',
        },
      ),
      shape(
        sid(10),
        'wall',
        { kind: 'rect', x: 13.5, y: 14.5, w: 9.5, h: 0.5 },
        {
          groupId: walls,
          wallMode: 'area',
        },
      ),
      shape(
        sid(4),
        'wall',
        { kind: 'rect', x: 1, y: 1.5, w: 0.5, h: 13 },
        {
          groupId: walls,
          wallMode: 'area',
        },
      ),
      shape(
        sid(5),
        'wall',
        { kind: 'rect', x: 22.5, y: 1.5, w: 0.5, h: 13 },
        {
          groupId: walls,
          wallMode: 'area',
        },
      ),
      shape(sid(6), 'door', { kind: 'rect', x: 11.5, y: 14.5, w: 2, h: 0.5 }),
      shape(
        sid(7),
        'wall',
        { kind: 'ellipse', cx: 7.5, cy: 8, rx: 1, ry: 1 },
        {
          groupId: pillars,
          wallMode: 'area',
        },
      ),
      shape(
        sid(8),
        'wall',
        { kind: 'ellipse', cx: 16.5, cy: 8, rx: 1, ry: 1 },
        { groupId: pillars, wallMode: 'area' },
      ),
      shape(sid(9), 'decor', {
        kind: 'ellipse',
        cx: 12,
        cy: 8,
        rx: 1.5,
        ry: 1.5,
      }),
    ],
    tokens: [],
  };
}

/**
 * «Коридор»: узкая полоса 24×8 с дверями по торцам и ловушкой; ящики у стен
 * собраны в группу. Подпись зоны центрируется на полу, ловушка сдвинута
 * вправо, чтобы не перекрывать её.
 */
function corridorTemplate(): SceneTemplateContent {
  const walls = gid(1);
  const crates = gid(2);
  return {
    grid: { ...GRID_24x8 },
    background: 'stone-dark',
    texture: 'off',
    primitives: [
      shape(
        sid(1),
        'floor',
        { kind: 'rect', x: 1, y: 2, w: 22, h: 4 },
        {
          label: 'Коридор',
        },
      ),
      shape(
        sid(2),
        'wall',
        { kind: 'rect', x: 1, y: 2, w: 22, h: 0.5 },
        {
          groupId: walls,
          wallMode: 'area',
        },
      ),
      shape(
        sid(3),
        'wall',
        { kind: 'rect', x: 1, y: 5.5, w: 22, h: 0.5 },
        {
          groupId: walls,
          wallMode: 'area',
        },
      ),
      shape(sid(4), 'door', { kind: 'rect', x: 1, y: 2.5, w: 0.5, h: 3 }),
      shape(sid(5), 'door', { kind: 'rect', x: 22.5, y: 2.5, w: 0.5, h: 3 }),
      shape(
        sid(6),
        'hazard',
        { kind: 'rect', x: 14.5, y: 3.5, w: 2, h: 1 },
        {
          label: 'Ловушка',
        },
      ),
      shape(
        sid(7),
        'decor',
        { kind: 'rect', x: 4.5, y: 3.5, w: 1, h: 1 },
        {
          groupId: crates,
        },
      ),
      shape(
        sid(8),
        'decor',
        { kind: 'rect', x: 19, y: 3, w: 1.5, h: 1 },
        {
          groupId: crates,
        },
      ),
    ],
    tokens: [],
  };
}

/**
 * «Арена»: круглая площадка в кольце стены, четыре колонны и четыре двери по
 * сторонам света (колонны и двери — группы), опасная зона в центре и один
 * базовый враг-токен 2×2 с ручными виталиями.
 *
 * Зазор между полом (r=9) и осевой линией кольца (r=10.5, line-стена
 * шириной 0.24) — 1.38 клетки. Это осознанный арт шаблона: WALLMODE его не
 * меняет и не пытается «залатать» авто-геометрией (см. этап 6 плана).
 */
function arenaTemplate(): SceneTemplateContent {
  const pillars = gid(1);
  const doors = gid(2);
  return {
    grid: { ...GRID_24x24 },
    background: 'stone-dark',
    texture: 'strong',
    primitives: [
      shape(sid(1), 'floor', { kind: 'ellipse', cx: 12, cy: 12, rx: 9, ry: 9 }),
      shape(
        sid(2),
        'wall',
        { kind: 'ellipse', cx: 12, cy: 12, rx: 10.5, ry: 10.5 },
        { label: 'Арена', wallMode: 'line' },
      ),
      shape(
        sid(3),
        'wall',
        { kind: 'ellipse', cx: 6.5, cy: 6.5, rx: 1, ry: 1 },
        {
          groupId: pillars,
          wallMode: 'area',
        },
      ),
      shape(
        sid(4),
        'wall',
        { kind: 'ellipse', cx: 17.5, cy: 6.5, rx: 1, ry: 1 },
        {
          groupId: pillars,
          wallMode: 'area',
        },
      ),
      shape(
        sid(5),
        'wall',
        { kind: 'ellipse', cx: 6.5, cy: 17.5, rx: 1, ry: 1 },
        { groupId: pillars, wallMode: 'area' },
      ),
      shape(
        sid(6),
        'wall',
        { kind: 'ellipse', cx: 17.5, cy: 17.5, rx: 1, ry: 1 },
        { groupId: pillars, wallMode: 'area' },
      ),
      shape(
        sid(7),
        'door',
        { kind: 'rect', x: 11.5, y: 1.5, w: 1, h: 1 },
        {
          groupId: doors,
        },
      ),
      shape(
        sid(8),
        'door',
        { kind: 'rect', x: 11.5, y: 21.5, w: 1, h: 1 },
        {
          groupId: doors,
        },
      ),
      shape(
        sid(9),
        'door',
        { kind: 'rect', x: 1.5, y: 11.5, w: 1, h: 1 },
        {
          groupId: doors,
        },
      ),
      shape(
        sid(10),
        'door',
        { kind: 'rect', x: 21.5, y: 11.5, w: 1, h: 1 },
        {
          groupId: doors,
        },
      ),
      shape(sid(11), 'hazard', {
        kind: 'ellipse',
        cx: 12,
        cy: 12,
        rx: 2,
        ry: 2,
      }),
      label(sid(12), 12, 4.5, 'Арена', 1.5),
    ],
    tokens: [
      {
        id: tid(1),
        kind: 'enemy',
        label: 'Противник',
        x: 11,
        y: 16,
        size: 2,
        visible: true,
        showHp: true,
        manualVitals: { current: 18, max: 24 },
      },
    ],
  };
}

/**
 * «Лагерь / таверна»: тёплая бумажная карта — поле, два шатра (группа),
 * костёр, лавки, припасы и деревья по углам; два несвязанных NPC-токена с
 * ручными виталиями. Сетка 24×16, фактура `soft`.
 */
function campTemplate(): SceneTemplateContent {
  const tents = gid(1);
  const benches = gid(2);
  const supplies = gid(3);
  const trees = gid(4);
  return {
    grid: { ...GRID_24x16 },
    background: 'paper',
    texture: 'soft',
    primitives: [
      shape(sid(1), 'floor', { kind: 'rect', x: 1, y: 1, w: 22, h: 14 }),
      label(sid(2), 12, 2.5, 'Лагерь', 1.5),
      shape(
        sid(3),
        'decor',
        {
          kind: 'polygon',
          points: [
            { x: 4, y: 6.5 },
            { x: 7, y: 3.5 },
            { x: 10, y: 6.5 },
          ],
        },
        { groupId: tents },
      ),
      shape(
        sid(4),
        'decor',
        {
          kind: 'polygon',
          points: [
            { x: 14, y: 6.5 },
            { x: 17, y: 3.5 },
            { x: 20, y: 6.5 },
          ],
        },
        { groupId: tents },
      ),
      shape(
        sid(5),
        'hazard',
        { kind: 'ellipse', cx: 12, cy: 10.5, rx: 1.5, ry: 1.5 },
        {
          label: 'Костёр',
        },
      ),
      shape(
        sid(6),
        'decor',
        { kind: 'rect', x: 7.5, y: 12, w: 3, h: 0.5 },
        {
          groupId: benches,
        },
      ),
      shape(
        sid(7),
        'decor',
        { kind: 'rect', x: 13.5, y: 12, w: 3, h: 0.5 },
        {
          groupId: benches,
        },
      ),
      shape(
        sid(8),
        'decor',
        { kind: 'rect', x: 10.5, y: 7.5, w: 3, h: 0.5 },
        {
          groupId: benches,
        },
      ),
      shape(
        sid(9),
        'decor',
        { kind: 'rect', x: 2, y: 11, w: 1.5, h: 1.5 },
        {
          groupId: supplies,
        },
      ),
      shape(
        sid(10),
        'decor',
        { kind: 'rect', x: 20.5, y: 11, w: 1.5, h: 1.5 },
        {
          groupId: supplies,
        },
      ),
      shape(
        sid(11),
        'decor',
        { kind: 'ellipse', cx: 2.5, cy: 2.5, rx: 1.5, ry: 1.5 },
        {
          groupId: trees,
        },
      ),
      shape(
        sid(12),
        'decor',
        { kind: 'ellipse', cx: 21.5, cy: 2.5, rx: 1.5, ry: 1.5 },
        {
          groupId: trees,
        },
      ),
    ],
    tokens: [
      npcToken(tid(1), 20, 5, 'Дозорный', 12, 12),
      npcToken(tid(2), 3, 8.5, 'Путник', 6, 10),
    ],
  };
}

/**
 * Встроенные пресеты в порядке показа. Каждый — валидная v9-сцена в лимитах
 * (≤300 примитивов, ≤64 токенов, ≤600 точек), без порталов и инициативы.
 */
export const SCENE_TEMPLATES: readonly SceneTemplate[] = [
  {
    id: 'empty',
    title: 'Пустая сцена',
    description: 'Чистая сетка 24×16 — начните с нуля.',
    ...emptyTemplate(),
  },
  {
    id: 'room',
    title: 'Комната',
    description: 'Зал в стенах с дверью, колоннами и столом.',
    ...roomTemplate(),
  },
  {
    id: 'corridor',
    title: 'Коридор',
    description: 'Узкий проход с дверями по торцам и ловушкой.',
    ...corridorTemplate(),
  },
  {
    id: 'arena',
    title: 'Арена',
    description: 'Круглая площадка, колонны, четыре двери и противник.',
    ...arenaTemplate(),
  },
  {
    id: 'camp',
    title: 'Лагерь / таверна',
    description: 'Тёплое место для привала: шатры, костёр и два NPC.',
    ...campTemplate(),
  },
];

const TEMPLATE_BY_ID = new Map<string, SceneTemplate>(
  SCENE_TEMPLATES.map((template) => [template.id, template]),
);

/** Найти встроенный пресет по id; `undefined` — такого нет (не бросает). */
export function getSceneTemplate(id: string): SceneTemplate | undefined {
  return TEMPLATE_BY_ID.get(id);
}

const TEMPLATE_PROBE_ID = 'sc_0000000000';
const TEMPLATE_PROBE_DATE = '2026-01-01T00:00:00.000Z';

/**
 * Строгий разбор содержимого шаблона теми же правилами, что у сцены v11:
 * собираем пробную запись с фиксированными id/rev/датами и отдаём
 * `parseSceneValue` (strict, состав стола не проверяется — `memberIds: null`).
 * Возвращает нормализованное содержимое или `null`, если данные невалидны.
 * Порталы/инициатива/имя сцены в содержимое шаблона не входят; группы токенов
 * отбрасываются (`templateToken`) — шаблон хранит только группы примитивов.
 */
export function parseTemplateContent(
  value: unknown,
  options: { legacy?: boolean } = {},
): SceneTemplateContent | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const probe: Record<string, unknown> = {
    v: options.legacy ? 11 : SCENE_SCHEMA_VERSION,
    id: TEMPLATE_PROBE_ID,
    name: 'template',
    grid: raw.grid,
    background: raw.background,
    texture: raw.texture,
    primitives: raw.primitives,
    tokens: raw.tokens,
    visibleToPlayers: false,
    rev: 1,
    createdAt: TEMPLATE_PROBE_DATE,
    updatedAt: TEMPLATE_PROBE_DATE,
  };
  try {
    const parsed = options.legacy
      ? upgradeSceneV11(probe, new Set())
      : parseSceneValue(probe, null, true);
    if (!parsed) return null;
    return {
      grid: parsed.grid,
      background: parsed.background,
      texture: parsed.texture,
      primitives: parsed.primitives,
      tokens: parsed.tokens.map(templateToken),
    };
  } catch (error) {
    if (error instanceof ScenePayloadError) return null;
    throw error;
  }
}

/**
 * Токен шаблона: без ссылок на лист/участника (шаблон переносим между
 * столами) и без группы — токен-группы в шаблонах не хранятся, их собирают
 * заново в сцене. Токены пресетов и пользовательских шаблонов проходят здесь
 * и при разборе, и при материализации.
 */
export function templateToken(token: SceneToken): SceneToken {
  if (
    token.memberId === undefined &&
    token.characterId === undefined &&
    token.groupId === undefined
  ) {
    return token;
  }
  const {
    memberId: _memberId,
    characterId: _characterId,
    groupId: _groupId,
    ...rest
  } = token;
  return rest as SceneToken;
}

/**
 * Материализовать содержимое в новую сцену: новые `sp_…`/`tk_…`, плоские
 * группы примитивов пересобираются с новыми `grp_…` (одиночные группы
 * отбрасываются), токены теряют ссылки и группы (`templateToken`) — шаблон
 * никогда не тащит привязки к листам, участникам и токен-группы. Исходное
 * содержимое не мутируется.
 */
export function materializeSceneContent(
  content: SceneTemplateContent,
): SceneTemplateContent {
  const primitives = remapCopiedGroupIds(
    content.primitives.map(
      (primitive) =>
        ({
          ...structuredClone(primitive),
          id: newScenePrimitiveId(),
        }) as ScenePrimitive,
    ),
  );
  const tokens = content.tokens.map((token) => ({
    ...templateToken(structuredClone(token)),
    id: newSceneTokenId(),
  }));
  return {
    grid: { ...content.grid },
    background: content.background,
    texture: content.texture,
    primitives,
    tokens,
  };
}

function templateName(
  template: SceneTemplate,
  requested: string | undefined,
): string {
  const name = (requested ?? template.title).trim();
  if (name === '') {
    throw new SceneTemplateError('invalid-name', 'template name is empty');
  }
  if (name.length > SCENE_LIMITS.nameChars) {
    throw new SceneTemplateError(
      'invalid-name',
      `template name is longer than ${SCENE_LIMITS.nameChars} characters`,
    );
  }
  return name;
}

/**
 * Собрать payload для создания сцены из встроенного пресета (по объекту или
 * id). `name` по умолчанию — `title` пресета; имя проверяется на пустоту и
 * лимит 80. Каждый вызов даёт новые id примитивов/токенов/групп.
 */
export function instantiateSceneTemplate(
  template: SceneTemplate | SceneTemplateId,
  options: { name?: string } = {},
): SceneTemplatePayload {
  const resolved =
    typeof template === 'string' ? getSceneTemplate(template) : template;
  if (!resolved) {
    throw new SceneTemplateError(
      'unknown-template',
      `unknown scene template: ${String(template)}`,
    );
  }
  return {
    name: templateName(resolved, options.name),
    ...materializeSceneContent(resolved),
  };
}

/**
 * Собрать payload из пользовательского шаблона (его содержимое уже прошло
 * проверку при чтении/сохранении). Экспортируется из `user-templates.ts`
 * через этот же материализатор, чтобы группы и id обрабатывались одинаково.
 */
export function instantiateTemplateContent(
  content: SceneTemplateContent,
  options: { name: string },
): SceneTemplatePayload {
  const name = options.name.trim();
  if (name === '') {
    throw new SceneTemplateError('invalid-name', 'template name is empty');
  }
  if (name.length > SCENE_LIMITS.nameChars) {
    throw new SceneTemplateError(
      'invalid-name',
      `template name is longer than ${SCENE_LIMITS.nameChars} characters`,
    );
  }
  return { name, ...materializeSceneContent(content) };
}
