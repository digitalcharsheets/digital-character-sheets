/**
 * Фикстуры раскладки portable 5.3: сцена, глава/локация с холстом, порталы и базовый стол для
 * парсер-тестов и конверт-тестов. Общая форма держит `folder` legacy 5.0 и
 * `chapterRef` в одном месте, чтобы тесты не копировали литерал.
 */

import type { PortableScene, PortableTable } from '@/lib/portable-table';
import type { SceneTexture } from '@/lib/scene';

export type LayoutSceneFixture = PortableScene & { folder?: string };

export interface LayoutSceneOptions {
  /** Одиночная сцена в главе. */
  chapterRef?: string;
  /** Legacy 5.0: папка сцены, которую парсер превращает в главу. */
  folder?: string;
  /** Фактура сцены (5.7+); по умолчанию `off`. */
  texture?: SceneTexture;
}

export interface LayoutLocationOptions {
  /** Явный холст локации; по умолчанию 48×32. */
  cols?: number;
  rows?: number;
}

/** Сцена для парсер-тестов: форма валидна, лишние поля — только опциями. */
export function makeLayoutScene(
  name: string,
  options: LayoutSceneOptions = {},
): LayoutSceneFixture {
  return {
    name,
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    texture: options.texture ?? 'off',
    primitives: [],
    tokens: [],
    visibleToPlayers: false,
    ...(options.chapterRef === undefined
      ? {}
      : { chapterRef: options.chapterRef }),
    ...(options.folder === undefined ? {} : { folder: options.folder }),
  };
}

export type LayoutTableFields = Pick<
  PortableTable,
  'chapters' | 'locations' | 'scenes' | 'activeSceneIndex'
>;

/** Валидная структура 5.3: глава, локация с холстом и одной сценой и сцена в главе. */
export function makeLayoutFields(
  options: LayoutLocationOptions = {},
): LayoutTableFields {
  return {
    chapters: [{ ref: 'chapter1', name: 'Акт I', order: 0 }],
    locations: [
      {
        ref: 'location1',
        chapterRef: 'chapter1',
        name: 'Замок',
        order: 0,
        cols: options.cols ?? 48,
        rows: options.rows ?? 32,
        grid: { unit: 'ft', size: 5 },
        background: 'stone-dark',
        visibleToPlayers: false,
        scenes: [{ sceneIndex: 1, x: 2, y: 3 }],
      },
    ],
    scenes: [
      makeLayoutScene('Пролог', { chapterRef: 'chapter1' }),
      makeLayoutScene('Зал'),
    ],
    activeSceneIndex: 1,
  };
}

/**
 * Сырой объект стола для `parsePortableTable`: `overrides` намеренно
 * `Record<string, unknown>`, чтобы тесты могли подставлять битые значения.
 */
export function makeLayoutTable(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    name: 'Стол',
    description: '',
    systemId: 'test-system',
    grants: [],
    ...makeLayoutFields(),
    ...overrides,
  };
}
