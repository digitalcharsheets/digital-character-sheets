import type {
  SceneGrid,
  ScenePrimitive,
  SceneRecord,
  SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: LABEL LAYOUT FIXTURES ──────────────────────────────────────
 * Сцены для приёмки R-14: 80-символьные имена на крошечных сетках 4×4 и
 * 4×6, длинные подписи зон, плотная сцена с токенами у краёв и в центре.
 * Длины строк держатся тестом (`LABEL_80.length === 80`); строки — реальные
 * слова с пробелами и дефисами, плюс одно неразрывное слово из 80 символов.
 *
 * Фикстуры — чистые данные, импортируют только типы из `@/lib/scene`, как
 * арена и перекрытия: их можно использовать в unit- и visual-сценариях.
 */

/** Ровно 80 символов: слова, запятая, дефисное слово. */
export const LABEL_80 =
  'Благословенный страж северных врат и хранитель древнего пламени, граф-хранитель!';
/** Второе 80-символьное имя: дефис в начале и длинные слова. */
export const LABEL_80_ALT =
  'Северо-западный хранитель древних врат и пламени, страж затопленного зала культа';
/** Неразрывное слово из 80 широких символов: рвётся только по символам. */
export const LABEL_80_SOLID = 'Ш'.repeat(80);
/** Длинное имя с дефисами: переносится после дефиса. */
export const LABEL_HYPHEN =
  'Тот-кто-держит-северные-враты-и-не-пускает-тени-в-затопленный-зал-культа-тьмы';
/** Длинная подпись зоны (70 символов). */
export const LONG_ZONE_LABEL =
  'Затопленный зал древнего культа и северный проход к алтарю под сводами';
/** Короткая подпись зоны для сравнения «короткая vs длинная». */
export const SHORT_ZONE_LABEL = 'Зал';

export const TINY_GRID_4X4: SceneGrid = {
  cols: 4,
  rows: 4,
  unit: 'ft',
  size: 5,
};
export const TINY_GRID_4X6: SceneGrid = {
  cols: 4,
  rows: 6,
  unit: 'ft',
  size: 5,
};
export const DENSE_GRID: SceneGrid = {
  cols: 16,
  rows: 12,
  unit: 'ft',
  size: 5,
};

function token(
  id: string,
  label: string,
  x: number,
  y: number,
  kind: SceneToken['kind'] = 'npc',
): SceneToken {
  return { id, kind, label, x, y, size: 1, visible: true, showHp: false };
}

function tinyTokens(rows: number): SceneToken[] {
  return [
    token('tk_T4A', LABEL_80, 0, 0, 'pc'),
    token('tk_T4B', LABEL_80_ALT, 3, 0),
    token('tk_T4C', LABEL_80_SOLID, 0, rows - 1, 'enemy'),
    token('tk_T4D', LABEL_HYPHEN, 3, rows - 1, 'pc'),
    token('tk_T4E', 'Страж врат', 1.5, 1.5),
  ];
}

function tinyPrimitives(rows: number): ScenePrimitive[] {
  return [
    {
      id: 'sp_T4ZONE',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: rows === 4 ? 1 : 0.5,
      y: rows === 4 ? 1 : 2,
      w: rows === 4 ? 2 : 3,
      h: rows === 4 ? 2 : 2,
      label: LONG_ZONE_LABEL,
    },
    {
      id: 'sp_T4MARK',
      kind: 'label',
      x: 0,
      y: 0,
      text: LABEL_80,
      opacity: 1,
    },
    {
      id: 'sp_T4WALL',
      kind: 'rect',
      role: 'wall',
      opacity: 1,
      x: 0,
      y: rows === 4 ? 3.5 : 4.5,
      w: 1,
      h: 0.5,
      label: 'Стена',

      wallMode: 'line',
    },
    {
      id: 'sp_T4DOOR',
      kind: 'rect',
      role: 'door',
      opacity: 1,
      x: 3,
      y: rows === 4 ? 3.5 : 4.5,
      w: 1,
      h: 0.5,
      label: 'Дверь',
    },
  ];
}

function tinyRecord(id: string, name: string, grid: SceneGrid): SceneRecord {
  return {
    v: 12,
    id,
    name,
    grid: { ...grid },
    background: 'stone-dark',
    texture: 'off',
    primitives: tinyPrimitives(grid.rows),
    tokens: tinyTokens(grid.rows),
    visibleToPlayers: true,
    rev: 1,
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
}

/** Крошечная сетка 4×4: 80-символьные имена в углах/центре + длинная зона. */
export const TINY_4X4_RECORD: SceneRecord = tinyRecord(
  'sc_LABEL00004',
  'Подписи 4×4',
  TINY_GRID_4X4,
);

/** Та же плотность на 4×6: проверяет, что кадр вытянут по строкам. */
export const TINY_4X6_RECORD: SceneRecord = tinyRecord(
  'sc_LABEL00006',
  'Подписи 4×6',
  TINY_GRID_4X6,
);

function denseTokens(): SceneToken[] {
  const tokens: SceneToken[] = [
    token('tk_DN00', LABEL_80, 0, 0, 'pc'),
    token('tk_DN01', LABEL_80_ALT, 15, 0),
    token('tk_DN02', LABEL_80_SOLID, 0, 11, 'enemy'),
    token('tk_DN03', LABEL_HYPHEN, 15, 11, 'pc'),
  ];
  const names = [
    'Страж A',
    'Страж B',
    'Страж C',
    'Страж D',
    'Страж E',
    'Страж F',
    'Страж G',
    'Страж H',
    'Лучник A',
    'Лучник B',
    'Лучник C',
    'Лучник D',
  ];
  // Центральная толпа 4×3 с шагом 0.5 клетки: подписи заведомо сталкиваются.
  for (let index = 0; index < names.length; index += 1) {
    const col = index % 4;
    const row = Math.floor(index / 4);
    tokens.push(
      token(
        `tk_DN${String(10 + index).padStart(2, '0')}`,
        names[index],
        7 + col * 0.5,
        5 + row * 0.5,
        index % 3 === 0 ? 'pc' : 'enemy',
      ),
    );
  }
  return tokens;
}

function densePrimitives(): ScenePrimitive[] {
  return [
    {
      id: 'sp_DNZONE',
      kind: 'rect',
      role: 'floor',
      opacity: 1,
      x: 5,
      y: 4,
      w: 6,
      h: 4,
      label: LONG_ZONE_LABEL,
    },
    {
      id: 'sp_DNWALL',
      kind: 'rect',
      role: 'wall',
      opacity: 1,
      x: 1,
      y: 1,
      w: 4,
      h: 1,
      label: 'Северная стена',

      wallMode: 'line',
    },
    {
      id: 'sp_DNWALL2',
      kind: 'rect',
      role: 'wall',
      opacity: 1,
      x: 11,
      y: 1,
      w: 4,
      h: 1,
      label: 'Южная стена',

      wallMode: 'line',
    },
    {
      id: 'sp_DNDOOR',
      kind: 'rect',
      role: 'door',
      opacity: 1,
      x: 7,
      y: 10,
      w: 2,
      h: 1,
      label: 'Врата',
    },
    {
      id: 'sp_DNMARK',
      kind: 'label',
      x: 7.5,
      y: 1.5,
      text: 'АЛТАРЬ',
      opacity: 1,
    },
    {
      id: 'sp_DNMARK2',
      kind: 'label',
      x: 7.5,
      y: 9.5,
      text: LABEL_80_ALT,
      opacity: 1,
      size: 0.8,
    },
  ];
}

/** Плотная сцена 16×12: 16 токенов (центр + углы), длинные зоны, стены/двери. */
export const DENSE_LABEL_RECORD: SceneRecord = {
  v: 12,
  id: 'sc_LABELDENSE',
  name: 'Плотные подписи',
  grid: { ...DENSE_GRID },
  background: 'stone-dark',
  texture: 'off',
  primitives: densePrimitives(),
  tokens: denseTokens(),
  visibleToPlayers: true,
  rev: 1,
  createdAt: '2026-12-19T00:00:00.000Z',
  updatedAt: '2026-12-19T00:00:00.000Z',
};

/** Ожидания для ассертов: сколько подписей каждого вида в фикстурах. */
export const LABEL_FIXTURE_EXPECTED = {
  tinyTokens: 5,
  tinyPrimitiveLabels: 4,
  denseTokens: 16,
  densePrimitiveLabels: 6,
  denseZoneTexts: [LONG_ZONE_LABEL, 'Северная стена', 'Южная стена', 'Врата'],
} as const;
