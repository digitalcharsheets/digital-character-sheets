import type {
  SceneBackground,
  ScenePrimitive,
  SceneRecord,
  SceneTexture,
  SceneToken,
  SceneUserTemplate,
} from '@/lib/scene';

/**
 * ─── LANDMARK: G5 UI FIXTURES ─────────────────────────────────────────────
 * Сцена для тестов панели слоёв, экспорта, шаблонов и копирования (G5):
 * пол, две стены в плоской группе, эллипс, метка и три токена (PC с ручными
 * HP, враг и скрытый враг). Чистые данные без импорта рантайма `src/`, чтобы
 * фикстуру можно было тянуть и в unit-тесты, и в Playwright-сценарии.
 */
export const G5_IDS = {
  party: 'p_AAAA000001',
  scene: 'sc_AAAA000001',
  chapter: 'ch_AAAA000001',
  location: 'loc_AAAA000001',
  floor: 'sp_AAAA000001',
  northWall: 'sp_AAAA000002',
  southWall: 'sp_AAAA000003',
  ellipse: 'sp_AAAA000004',
  label: 'sp_AAAA000005',
  group: 'grp_AAAA000001',
  pcToken: 'tk_AAAA000001',
  enemyToken: 'tk_AAAA000002',
  hiddenToken: 'tk_AAAA000003',
  portal: 'po_AAAA000001',
} as const;

export const G5_SCENE_NAME = 'Layers workshop';

export const G5_GRID = { cols: 16, rows: 12, unit: 'ft', size: 5 } as const;

export const G5_TOKENS: readonly SceneToken[] = [
  {
    id: G5_IDS.pcToken,
    kind: 'pc',
    label: 'Mira',
    x: 3,
    y: 3,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 7, max: 10 },
  },
  {
    id: G5_IDS.enemyToken,
    kind: 'enemy',
    label: 'Raider',
    x: 8,
    y: 5,
    size: 1,
    visible: true,
    showHp: true,
    manualVitals: { current: 5, max: 8 },
  },
  {
    id: G5_IDS.hiddenToken,
    kind: 'enemy',
    label: 'Hidden scout',
    x: 12,
    y: 7,
    size: 1,
    visible: false,
    showHp: false,
  },
];

export const G5_PRIMITIVES: readonly ScenePrimitive[] = [
  {
    id: G5_IDS.floor,
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 1,
    y: 1,
    w: 12,
    h: 8,
    label: 'Hall',
  },
  {
    id: G5_IDS.northWall,
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    x: 1,
    y: 1,
    w: 12,
    h: 0.5,
    label: 'North wall',
    groupId: G5_IDS.group,

    wallMode: 'line',
  },
  {
    id: G5_IDS.southWall,
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    x: 1,
    y: 8.5,
    w: 12,
    h: 0.5,
    label: 'South wall',
    groupId: G5_IDS.group,

    wallMode: 'line',
  },
  {
    id: G5_IDS.ellipse,
    kind: 'ellipse',
    role: 'decor',
    opacity: 1,
    cx: 6,
    cy: 4,
    rx: 1,
    ry: 1,
    label: 'Dais',
  },
  {
    id: G5_IDS.label,
    kind: 'label',
    x: 10,
    y: 2,
    text: 'Altar',
    opacity: 1,
  },
];

/**
 * Сцена панели слоёв: z-порядок примитивов снизу вверх — пол, северная стена
 * (группа), южная стена (группа), эллипс, метка. В панели сверху вниз:
 * Altar, Dais, группа «Северная/Южная стена» (южная выше северной), Hall;
 * токены — Hidden scout, Raider, Mira.
 */
/** PATCH-тело сцены для визуального сида: фон/фактура/фигуры/токены. */
export function g5ScenePatch(): {
  background: SceneBackground;
  texture: SceneTexture;
  primitives: ScenePrimitive[];
  tokens: SceneToken[];
} {
  const scene = g5LayersScene();
  return {
    background: scene.background,
    texture: scene.texture,
    primitives: scene.primitives.map((primitive) => ({ ...primitive })),
    tokens: scene.tokens.map((token) => ({ ...token })),
  };
}

export const G5_USER_TEMPLATE_ID = 'tpl_AAAA000001';
export const G5_USER_TEMPLATE_NAME = 'Saved hall';

/**
 * Пользовательский шаблон для визуального сценария (localStorage устройства):
 * пол + эллипс и PC-токен из той же фикстуры, сетка 16×12.
 */
export function g5UserTemplate(
  id: string = G5_USER_TEMPLATE_ID,
  name: string = G5_USER_TEMPLATE_NAME,
  description = 'From the last session',
): SceneUserTemplate {
  return {
    id,
    name,
    description,
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
    content: {
      grid: { ...G5_GRID },
      background: 'stone-dark',
      texture: 'soft',
      primitives: [G5_PRIMITIVES[0], G5_PRIMITIVES[3]].map((primitive) => ({
        ...primitive,
      })),
      tokens: [{ ...G5_TOKENS[0] }],
    },
  };
}

export function g5LayersScene(
  overrides: Partial<SceneRecord> = {},
): SceneRecord {
  return {
    v: 12,
    id: G5_IDS.scene,
    name: G5_SCENE_NAME,
    grid: { ...G5_GRID },
    background: 'stone-dark',
    texture: 'soft',
    primitives: G5_PRIMITIVES.map((primitive) => ({ ...primitive })),
    tokens: G5_TOKENS.map((token) => ({ ...token })),
    visibleToPlayers: false,
    chapterId: G5_IDS.chapter,
    rev: 1,
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
    ...overrides,
  };
}

/**
 * Общая основа «несмежной группы» для тестов панели слоёв: северная стена в
 * группе и пол под ней; третий участник (эллипс или южная стена) добавляет
 * сам тест.
 */
export const G5_GROUPED_FLOOR: readonly ScenePrimitive[] = [
  {
    id: G5_IDS.northWall,
    kind: 'rect',
    role: 'wall',
    opacity: 1,
    x: 1,
    y: 1,
    w: 10,
    h: 0.5,
    groupId: G5_IDS.group,

    wallMode: 'line',
  },
  {
    id: G5_IDS.floor,
    kind: 'rect',
    role: 'floor',
    opacity: 1,
    x: 1,
    y: 2,
    w: 10,
    h: 6,
  },
];
