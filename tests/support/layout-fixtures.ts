import type {
  LayoutScene,
  PartyChapterRecord,
  PartyLocationRecord,
} from '@/lib/parties/layout';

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
