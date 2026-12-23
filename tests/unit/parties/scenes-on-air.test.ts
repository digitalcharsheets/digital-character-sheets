// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SceneCard } from '@/components/parties/scene-card';
import { ScenesLibrary } from '@/components/parties/scenes-library';
import type { SceneLibraryController } from '@/components/parties/use-scene-library';
import type { SceneListData } from '@/components/scene/scene-client';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';
import { SCENE_LIMITS } from '@/lib/scene';

import { sceneSummary } from '@tests/support/layout-fixtures';
import { withChildren } from '@tests/support/sdk-dom';

vi.mock('@/components/parties/scene-preview', () => ({
  ScenePreview: () => null,
}));
vi.mock('@/components/parties/scenes-gallery', () => ({
  ScenesGallery: () => null,
}));
vi.mock('@/components/parties/chapter-list', () => ({
  ChapterList: () => null,
}));
vi.mock('@/components/parties/name-dialog', () => ({ NameDialog: () => null }));
vi.mock('@/components/parties/location-dialog', () => ({
  LocationDialog: () => null,
}));
vi.mock('@/components/parties/confirm-dialog', () => ({
  ConfirmDialog: () => null,
}));
vi.mock('@/components/parties/place-scene-dialog', () => ({
  PlaceSceneDialog: () => null,
}));

afterEach(() => cleanup());

/**
 * ─── LANDMARK: SCENES ON AIR ──────────────────────────────────────────────
 * Библиотека сцен: один индикатор «Live: name»/«Not live» в строке счётчика
 * и ни одного бейджа на карточке сцены. Карточка сохраняет состояние
 * активации через кнопку (aria-pressed, зелёный, title/aria по новым ключам).
 */

const HALL = sceneSummary({ id: 'sc_hall', name: 'Hall', active: true });

const GALLERY_SCENE = {
  id: HALL.id,
  name: HALL.name,
  grid: HALL.grid,
  background: HALL.background,
  primitiveCount: HALL.primitiveCount,
  tokenCount: HALL.tokenCount,
  updatedAt: HALL.updatedAt,
};

function renderCard(active: boolean) {
  const onActivate = vi.fn();
  const view = render(
    createElement(
      LanguageProvider,
      withChildren(
        { initialLanguage: 'en' as const, initialMessages: enTranslations },
        createElement(SceneCard, {
          partyId: 'party_1',
          scene: GALLERY_SCENE,
          active,
          readOnly: false,
          audience: 'gm' as const,
          onOpen: vi.fn(),
          onEdit: vi.fn(),
          onActivate,
        }),
      ),
    ),
  );
  return { ...view, onActivate };
}

describe('SceneCard: активация без текстового бейджа', () => {
  it('активная: кнопка «Live» с aria-pressed и снятием с эфира', () => {
    const { onActivate } = renderCard(true);
    const card = screen.getByTestId('scene-gallery-card');
    expect(card.textContent).not.toContain('On screen');
    expect(card.className).toContain('ring-2');
    const button = screen.getByTestId('scene-gallery-activate');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('title', 'Take off air');
    expect(button).toHaveAttribute('aria-label', 'Take scene “Hall” off air');
    // Статус не дублируется видимым текстом на карточке.
    expect(screen.queryByText('Live')).toBeNull();
    fireEvent.click(button);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('неактивная: «Show live» и aria-label по новому ключу', () => {
    const { onActivate } = renderCard(false);
    const button = screen.getByTestId('scene-gallery-activate');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('title', 'Show live');
    expect(button).toHaveAttribute('aria-label', 'Show scene “Hall” live');
    fireEvent.click(button);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it('игроку кнопка активации не показывается', () => {
    render(
      createElement(
        LanguageProvider,
        withChildren(
          { initialLanguage: 'en' as const, initialMessages: enTranslations },
          createElement(SceneCard, {
            partyId: 'party_1',
            scene: GALLERY_SCENE,
            active: true,
            readOnly: true,
            audience: 'player' as const,
            onOpen: vi.fn(),
          }),
        ),
      ),
    );
    expect(screen.queryByTestId('scene-gallery-activate')).toBeNull();
    expect(screen.getByTestId('scene-gallery-card').textContent).not.toContain(
      'On screen',
    );
  });
});

function makeLibrary(overrides: Partial<SceneLibraryController> = {}) {
  const noop = vi.fn();
  return {
    chapters: [],
    activeChapterId: null,
    activeChapter: null,
    setActiveChapterId: noop,
    createChapter: noop,
    renameChapter: noop,
    deleteChapter: noop,
    reorderChapters: noop,
    moveChapter: noop,
    createLocation: noop,
    updateLocation: noop,
    deleteLocation: noop,
    reorderLocations: noop,
    moveLocation: noop,
    addSceneToLocation: noop,
    moveSceneBetweenLocations: noop,
    matchSceneToLocation: noop,
    placeScene: noop,
    reorderSceneSubset: noop,
    reportError: noop,
    selectLocation: noop,
    ...overrides,
  } as unknown as SceneLibraryController;
}

function renderLibrary(activeSceneId: string | null) {
  const list: SceneListData = {
    scenes: [HALL],
    chapters: [],
    locations: [],
    activeSceneId,
    scenesRev: 1,
  };
  return render(
    createElement(
      LanguageProvider,
      withChildren(
        { initialLanguage: 'en' as const, initialMessages: enTranslations },
        createElement(ScenesLibrary, {
          partyId: 'party_1',
          list,
          readOnly: false,
          library: makeLibrary(),
          onOpenViewer: vi.fn(),
          onOpenLocationViewer: vi.fn(),
          onOpenEditor: vi.fn(),
          onActivateScene: vi.fn(),
          onDeleteScene: vi.fn(),
          onCreateScene: vi.fn(),
        }),
      ),
    ),
  );
}

describe('ScenesLibrary: один индикатор у счётчика', () => {
  it('«Live: name» живёт внутри строки счётчика и дублей не имеет', () => {
    renderLibrary(HALL.id);
    const count = screen.getByTestId('library-scene-count');
    const indicator = screen.getByTestId('library-on-tv');
    expect(count.contains(indicator)).toBe(true);
    expect(screen.getAllByTestId('library-on-tv')).toHaveLength(1);
    expect(indicator.textContent).toBe('Live: Hall');
    expect(count.textContent).toContain('·');
    expect(count.textContent).toContain(`1 / ${SCENE_LIMITS.scenesPerParty}`);
    expect(screen.queryByText('On TV')).toBeNull();
    expect(screen.queryByText('Not on TV')).toBeNull();
  });

  it('без активной сцены — «Not live» в той же строке', () => {
    renderLibrary(null);
    const count = screen.getByTestId('library-scene-count');
    const indicator = screen.getByTestId('library-on-tv');
    expect(count.contains(indicator)).toBe(true);
    expect(indicator.textContent).toBe('Not live');
    expect(count.textContent).toContain('1 / ');
  });
});
