// @vitest-environment jsdom
import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GmRunScenes } from '@/components/parties/gm-run-scenes';
import type { SceneListData } from '@/components/scene/scene-client';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';

import { sceneSummary } from '@tests/support/layout-fixtures';
import { withChildren } from '@tests/support/sdk-dom';

afterEach(() => cleanup());

/**
 * ─── LANDMARK: GM RUN SCENES TREE ─────────────────────────────────────────
 * Дерево сцен ведения: глава → локации/одиночные сцены → сцены, сцены без
 * главы отдельно. По умолчанию раскрыт только путь текущей сцены; остальные
 * группы свёрнуты, у свёрнутой группы с активной сценой остаётся точка.
 */

const STAMP = '2026-01-01T00:00:00.000Z';
const HALL = sceneSummary({
  id: 'sc_hall',
  name: 'Hall of the drowned',
  chapterId: 'ch_1',
  locationId: 'loc_1',
  active: true,
});
const CORRIDOR = sceneSummary({
  id: 'sc_corridor',
  name: 'Collapsed corridor',
  chapterId: 'ch_1',
  locationId: 'loc_1',
});
const EAST = sceneSummary({
  id: 'sc_east',
  name: 'East chamber',
  chapterId: 'ch_1',
  locationId: 'loc_1',
});
const CAMP = sceneSummary({
  id: 'sc_camp',
  name: 'Camp by the river',
  chapterId: 'ch_1',
});
const TOWER = sceneSummary({
  id: 'sc_tower',
  name: 'Watchtower',
  chapterId: 'ch_2',
});
const LOOSE = sceneSummary({ id: 'sc_loose', name: 'Loose cave' });

const LIST: SceneListData = {
  scenes: [HALL, CORRIDOR, EAST, CAMP, TOWER, LOOSE],
  chapters: [
    {
      id: 'ch_1',
      name: 'Chapter 1',
      order: 1,
      createdAt: STAMP,
      updatedAt: STAMP,
    },
    {
      id: 'ch_2',
      name: 'Chapter 2',
      order: 2,
      createdAt: STAMP,
      updatedAt: STAMP,
    },
  ],
  locations: [
    {
      id: 'loc_1',
      chapterId: 'ch_1',
      name: 'Flooded crypt',
      order: 1,
      cols: 48,
      rows: 32,
      grid: { unit: 'ft', size: 5 },
      background: 'stone-dark',
      visibleToPlayers: false,
      scenes: [
        { sceneId: HALL.id, x: 0, y: 0 },
        { sceneId: CORRIDOR.id, x: 24, y: 0 },
        { sceneId: EAST.id, x: 24, y: 12 },
      ],
      createdAt: STAMP,
      updatedAt: STAMP,
    },
  ],
  activeSceneId: HALL.id,
  scenesRev: 3,
};

const STANDALONE = 'Standalone scenes';
const NO_CHAPTER = 'No chapter';

function renderScenes(
  currentSceneId: string | null,
  variant: 'sidebar' | 'strip' = 'sidebar',
) {
  return render(
    createElement(
      LanguageProvider,
      withChildren(
        { initialLanguage: 'en' as const, initialMessages: enTranslations },
        createElement(GmRunScenes, {
          list: LIST,
          currentSceneId,
          activeSceneId: HALL.id,
          variant,
          onOpen: vi.fn(),
        }),
      ),
    ),
  );
}

function chapterToggle(label: string) {
  return screen
    .getAllByTestId('gm-run-scene-chapter-toggle')
    .find((button) => button.textContent?.includes(label))!;
}

function groupToggle(label: string) {
  return screen
    .getAllByTestId('gm-run-scene-group-toggle')
    .find((button) => button.textContent?.includes(label))!;
}

describe('GmRunScenes: дерево и раскрытие пути текущей сцены', () => {
  for (const variant of ['sidebar', 'strip'] as const) {
    it(`${variant}: глава → локация/одиночные → сцены, сцены без главы отдельно`, () => {
      renderScenes(HALL.id, variant);
      // Главы идут по порядку; локация и одиночная группа — внутри главы 1.
      expect(screen.getAllByTestId('gm-run-scene-chapter')).toHaveLength(2);
      expect(
        screen
          .getAllByTestId('gm-run-scene-chapter-toggle')
          .map((button) => button.textContent?.replace(/\s+/g, ' ').trim()),
      ).toEqual([
        expect.stringContaining('Chapter 1'),
        expect.stringContaining('Chapter 2'),
      ]);
      expect(screen.getAllByTestId('gm-run-scene-group')).toHaveLength(3);
      expect(groupToggle('Flooded crypt')).toHaveAttribute(
        'aria-expanded',
        'true',
      );
      expect(groupToggle(STANDALONE)).toHaveAttribute('aria-expanded', 'false');
      expect(groupToggle(NO_CHAPTER)).toHaveAttribute('aria-expanded', 'false');
      // Раскрыта только локация текущей сцены: три её сцены.
      expect(screen.getAllByTestId('gm-run-scene-item')).toHaveLength(3);
      expect(screen.getByText('Hall of the drowned')).toBeVisible();
      expect(screen.getByText('Collapsed corridor')).toBeVisible();
      expect(screen.getByText('East chamber')).toBeVisible();
      // Глава 2 свёрнута: её сцена не отрисована.
      expect(chapterToggle('Chapter 2')).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      expect(screen.queryByText('Watchtower')).toBeNull();
    });
  }

  it('текущая сцена в одиночной группе раскрывает её, локация остаётся свёрнутой', () => {
    renderScenes(CAMP.id);
    expect(chapterToggle('Chapter 1')).toHaveAttribute('aria-expanded', 'true');
    expect(groupToggle('Flooded crypt')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(groupToggle(STANDALONE)).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('gm-run-scene-item')).toHaveLength(1);
    expect(screen.getByText('Camp by the river')).toBeVisible();
    expect(screen.queryByText('Hall of the drowned')).toBeNull();
  });

  it('текущая сцена во второй главе раскрывает только её', () => {
    renderScenes(TOWER.id);
    expect(chapterToggle('Chapter 1')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(chapterToggle('Chapter 2')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('gm-run-scene-item')).toHaveLength(1);
    expect(screen.getByText('Watchtower')).toBeVisible();
    // Активная сцена (Hall) в свёрнутой главе 1 — зелёная точка.
    expect(
      within(chapterToggle('Chapter 1')).getByTestId('gm-run-scene-active-dot'),
    ).toBeTruthy();
  });

  it('сцена без главы раскрывает свою группу, главы остаются свёрнутыми', () => {
    renderScenes(LOOSE.id);
    expect(chapterToggle('Chapter 1')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(groupToggle(NO_CHAPTER)).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('gm-run-scene-item')).toHaveLength(1);
    expect(screen.getByText('Loose cave')).toBeVisible();
    expect(
      within(chapterToggle('Chapter 1')).getByTestId('gm-run-scene-active-dot'),
    ).toBeTruthy();
  });
});

describe('GmRunScenes: ручное сворачивание', () => {
  it('сворачивание главы с активной сценой оставляет зелёную точку и прячет сцены', () => {
    renderScenes(HALL.id);
    const chapter1 = chapterToggle('Chapter 1');
    fireEvent.click(chapter1);
    expect(chapter1).toHaveAttribute('aria-expanded', 'false');
    expect(
      within(chapter1).getByTestId('gm-run-scene-active-dot'),
    ).toBeTruthy();
    expect(screen.queryAllByTestId('gm-run-scene-item')).toHaveLength(0);
    fireEvent.click(chapter1);
    expect(screen.getAllByTestId('gm-run-scene-item')).toHaveLength(3);
  });

  it('свёрнутая группа раскрывается кликом и показывает свои сцены', () => {
    renderScenes(HALL.id, 'strip');
    const standalone = groupToggle(STANDALONE);
    expect(standalone).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(standalone);
    expect(standalone).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('gm-run-scene-item')).toHaveLength(4);
    expect(screen.getByText('Camp by the river')).toBeVisible();
  });
});
