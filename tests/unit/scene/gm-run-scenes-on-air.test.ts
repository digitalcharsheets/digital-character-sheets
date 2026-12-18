// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GmRunScenes } from '@/components/parties/gm-run-scenes';
import type { SceneListData } from '@/components/scene/scene-client';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';

import { sceneSummary } from '@tests/support/layout-fixtures';
import { withChildren } from '@tests/support/sdk-dom';

afterEach(() => cleanup());

/**
 * ─── LANDMARK: GM RUN SCENES ON AIR ───────────────────────────────────────
 * Список сцен в ведении помечает активную сцену единым термином «Live»
 * (RU «В эфире»): старых «On screen»/«On TV» в разметке быть не должно.
 * Проверяем обе разметки — боковую колонку и полосу над картой.
 */

const HALL = sceneSummary({
  id: 'sc_hall',
  name: 'Hall of the drowned',
  active: true,
});

const EAST = sceneSummary({ ...HALL, id: 'sc_east', name: 'East chamber' });

const LIST: SceneListData = {
  scenes: [HALL, EAST],
  chapters: [],
  locations: [],
  activeSceneId: HALL.id,
  scenesRev: 1,
};

function renderScenes(variant: 'sidebar' | 'strip') {
  return render(
    createElement(
      LanguageProvider,
      withChildren(
        { initialLanguage: 'en' as const, initialMessages: enTranslations },
        createElement(GmRunScenes, {
          list: LIST,
          currentSceneId: HALL.id,
          activeSceneId: HALL.id,
          variant,
          onOpen: vi.fn(),
        }),
      ),
    ),
  );
}

describe('GmRunScenes: статус эфира', () => {
  for (const variant of ['sidebar', 'strip'] as const) {
    it(`${variant}: активная сцена отмечена точкой и aria-current, без текста`, () => {
      renderScenes(variant);
      const items = screen.getAllByTestId('gm-run-scene-item');
      expect(items).toHaveLength(2);
      const hall = items.find(
        (item) => item.getAttribute('data-scene-id') === HALL.id,
      );
      const east = items.find(
        (item) => item.getAttribute('data-scene-id') === EAST.id,
      );
      // Текстового бейджа статуса в списке нет: только точка и подсветка.
      expect(hall?.textContent).not.toContain('Live');
      expect(hall?.textContent).not.toContain('On screen');
      expect(hall).toHaveAttribute('data-active', 'true');
      expect(hall).toHaveAttribute('aria-current', 'true');
      expect(hall?.querySelector('.bg-success')).not.toBeNull();
      expect(east?.querySelector('.bg-success')).toBeNull();
      expect(screen.queryByText('Live')).toBeNull();
      expect(screen.queryByText('On screen')).toBeNull();
      expect(screen.queryByText('On TV')).toBeNull();
    });
  }
});
