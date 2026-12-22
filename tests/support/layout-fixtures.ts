import type {
  LayoutScene,
  PartyChapterRecord,
  PartyLocationRecord,
} from '@/lib/parties/layout';
import type { SceneSummaryView } from '@/lib/scene';

/** Общие фабрики записей раскладки для тестов модели и нормализаторов. */
export const LAYOUT_T1 = '2026-12-16T09:00:00.000Z';
export const LAYOUT_CH1 = 'ch_AAAAAAAAAA';
export const LAYOUT_LOC1 = 'loc_AAAAAAAAAA';

export function chapter(
  overrides: Partial<PartyChapterRecord> = {},
): PartyChapterRecord {
  return {
    id: LAYOUT_CH1,
    name: 'Глава',
    order: 0,
    createdAt: LAYOUT_T1,
    updatedAt: LAYOUT_T1,
    ...overrides,
  };
}

export function location(
  overrides: Partial<PartyLocationRecord> = {},
): PartyLocationRecord {
  return {
    id: LAYOUT_LOC1,
    chapterId: LAYOUT_CH1,
    name: 'Локация',
    order: 0,
    cols: 48,
    rows: 32,
    grid: { unit: 'ft', size: 5 },
    background: 'stone-dark',
    visibleToPlayers: false,
    scenes: [],
    createdAt: LAYOUT_T1,
    updatedAt: LAYOUT_T1,
    ...overrides,
  };
}

export function layoutScene(overrides: Partial<LayoutScene> = {}): LayoutScene {
  return {
    id: 'sc_AAAAAAAAAA',
    grid: { cols: 4, rows: 4, unit: 'ft', size: 5 },
    background: 'stone-dark',
    ...overrides,
  };
}

/** Сводка сцены для обзора/библиотеки: один источник для UI-тестов «В эфире». */
export function sceneSummary(
  overrides: Partial<SceneSummaryView> = {},
): SceneSummaryView {
  return {
    id: 'sc_AAAAAAAAAA',
    name: 'Hall',
    grid: { cols: 16, rows: 10, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: 'off',
    rev: 1,
    createdAt: LAYOUT_T1,
    updatedAt: LAYOUT_T1,
    primitiveCount: 0,
    tokenCount: 0,
    visibleTokenCount: 0,
    active: false,
    visibleToPlayers: true,
    ...overrides,
  };
}
