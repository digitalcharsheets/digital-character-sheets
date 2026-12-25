// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CharacterTablesPopover } from '@/components/parties/character-tables-popover';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';

import { withChildren } from '@tests/support/sdk-dom';

/**
 * ─── LANDMARK: CHARACTER TABLES POPOVER TESTS ─────────────────────────────
 * Попап листа показывает описание стола, если оно есть, и не повторяет
 * редакцию: все гранты листа принадлежат его редакции, поэтому подпись
 * «2-я редакция» под названием стола была бы лишней и без контекста игры.
 */

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const resource = vi.hoisted(() => ({
  data: {
    parties: [
      {
        id: 'party-1',
        name: 'Campaign with description',
        description: 'A campaign about the frozen north.',
        systemId: 'test-system',
        role: 'gm',
        archivedAt: null,
        active: true,
        mode: 'sheet',
        kind: 'pc',
      },
      {
        id: 'party-2',
        name: 'Campaign without description',
        description: '',
        systemId: 'test-system',
        role: 'player',
        archivedAt: null,
        active: false,
        mode: 'sheet',
        kind: 'pc',
      },
    ],
    activeCount: 1,
    limit: 10,
  },
  loading: false,
  failed: false,
  reload: vi.fn(),
}));

vi.mock('@/components/tables/data/use-table-resource', () => ({
  useTableResource: () => resource,
}));
vi.mock('@/hooks/use-viewport-flags', () => ({
  useViewportFlags: () => ({ isSmallScreen: false }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/character/char-1',
  useRouter: () => ({ push: vi.fn() }),
}));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPopover() {
  render(
    createElement(
      LanguageProvider,
      withChildren(
        { initialLanguage: 'en' as const, initialMessages: enTranslations },
        createElement(CharacterTablesPopover, { characterId: 'char-1' }),
      ),
    ),
  );
}

describe('CharacterTablesPopover: описание вместо редакции', () => {
  it('показывает описание и не повторяет редакцию', async () => {
    renderPopover();
    fireEvent.click(screen.getByTestId('tables-button'));

    const withDescription = await screen.findByRole('link', {
      name: /Campaign with description/,
    });
    expect(withDescription).toHaveTextContent(
      'A campaign about the frozen north.',
    );
    expect(withDescription).not.toHaveTextContent('Edition');
    expect(
      withDescription.querySelector(
        '[data-testid="character-table-description"]',
      ),
    ).toHaveAttribute('title', 'A campaign about the frozen north.');

    const withoutDescription = screen.getByRole('link', {
      name: /Campaign without description/,
    });
    expect(withoutDescription).not.toHaveTextContent('Edition');
    expect(
      withoutDescription.querySelector(
        '[data-testid="character-table-description"]',
      ),
    ).toBeNull();
  });
});
