// @vitest-environment jsdom
import { createElement, Fragment } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CharacterProvider,
  useCharacterContext,
} from '@/context/character-context';
import { SharedCharacterProvider } from '@/context/shared-character-context';
import { useSectionDraft } from '@/hooks/use-section-draft';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';
import type { Character } from '@/lib/types';

import {
  captureInto,
  createRegistryHandle,
  RegistryCapture,
  withChildren,
} from '@tests/support/sdk-dom';

/**
 * Контекст листа: `editMode` по умолчанию выключен, гостевая ссылка только
 * для чтения (`readOnly: true`, `setEditMode` — no-op), а смена `pathname`
 * возвращает просмотр. `CharacterProvider` тянет auth, bootstrap и сеть,
 * поэтому его зависимости подменены; проверяется именно контекст и связка с
 * реестром dirty.
 */
const nav = vi.hoisted(() => ({
  pathname: '/character/a',
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => nav,
}));

vi.mock('@/context/local-auth-context', () => ({
  useLocalAuth: () => ({
    user: null,
    isUserLoading: false,
    lastAuthKind: null,
    logout: () => undefined,
  }),
}));

vi.mock('@/context/language-context', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    language: 'en',
    setLanguage: () => undefined,
    tUnsafe: (key: string) => key,
    tPlural: (key: string) => key,
  }),
}));

vi.mock('@/context/characters/use-character-bootstrap', () => ({
  useCharacterBootstrap: () => undefined,
}));

vi.mock('@/context/characters/use-character-freshness', () => ({
  useCharacterFreshness: () => ({
    refreshCharacters: async () => 'skipped',
    refreshCharacter: async () => 'skipped',
  }),
}));

vi.mock('@/context/characters/use-save-pipeline', () => ({
  useSavePipeline: () => ({
    enqueueSave: () => undefined,
    hasPendingSaves: () => false,
    flushSaves: async () => undefined,
    retryPendingSaves: () => undefined,
  }),
}));

const character: Character = { id: 'char-1', name: 'Hero' };

function Probe() {
  const ctx = useCharacterContext();
  return createElement(
    'div',
    null,
    createElement('span', { 'data-testid': 'edit-mode' }, String(ctx.editMode)),
    createElement('span', { 'data-testid': 'read-only' }, String(ctx.readOnly)),
    createElement(
      'span',
      { 'data-testid': 'hide-notes' },
      String(ctx.hideNotes),
    ),
    createElement(
      'span',
      { 'data-testid': 'unsaved' },
      String(ctx.hasUnsavedChanges),
    ),
    createElement(
      'button',
      { 'data-testid': 'set-edit', onClick: () => ctx.setEditMode(true) },
      'edit',
    ),
  );
}

function DraftProbe() {
  const { setDraft } = useSectionDraft({
    source: 'source',
    syncKey: 'char-1',
    save: () => undefined,
    autoSaveMs: 0,
  });
  return createElement(
    'button',
    { 'data-testid': 'make-dirty', onClick: () => setDraft('changed') },
    'dirty',
  );
}

function ProviderChildren({
  handle,
}: {
  handle?: ReturnType<typeof createRegistryHandle>;
}) {
  return createElement(
    'div',
    null,
    handle
      ? createElement(RegistryCapture, { onStore: captureInto(handle) })
      : null,
    createElement(Probe),
    createElement(DraftProbe),
  );
}

afterEach(() => {
  cleanup();
  nav.pathname = '/character/a';
  vi.restoreAllMocks();
});

describe('useCharacterContext без провайдера', () => {
  it('бросает ошибку', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useCharacterContext())).toThrow(
      'useCharacterContext must be used within a CharacterProvider',
    );
  });
});

describe('SharedCharacterProvider (гостевая ссылка)', () => {
  it('отдаёт readOnly: true и editMode: false, setEditMode ничего не меняет', () => {
    render(
      createElement(
        SharedCharacterProvider,
        withChildren(
          { character, permissions: DEFAULT_SHARE_PERMISSIONS },
          createElement(Probe),
        ),
      ),
    );

    expect(screen.getByTestId('edit-mode')).toHaveTextContent('false');
    expect(screen.getByTestId('read-only')).toHaveTextContent('true');
    expect(screen.getByTestId('unsaved')).toHaveTextContent('false');

    fireEvent.click(screen.getByTestId('set-edit'));
    expect(screen.getByTestId('edit-mode')).toHaveTextContent('false');
  });

  it('прячет заметки в элементах, если право sheetNotes закрыто, и даёт реестр', () => {
    const registry = createRegistryHandle();
    const { rerender } = render(
      createElement(
        SharedCharacterProvider,
        withChildren(
          { character, permissions: DEFAULT_SHARE_PERMISSIONS },
          createElement(
            Fragment,
            null,
            createElement(RegistryCapture, { onStore: captureInto(registry) }),
            createElement(Probe),
          ),
        ),
      ),
    );

    expect(registry.current?.saveAll).toBeTypeOf('function');
    expect(registry.current?.hasDirty?.()).toBe(false);
    expect(screen.getByTestId('hide-notes')).toHaveTextContent('false');

    rerender(
      createElement(
        SharedCharacterProvider,
        withChildren(
          {
            character,
            permissions: { ...DEFAULT_SHARE_PERMISSIONS, sheetNotes: false },
          },
          createElement(
            Fragment,
            null,
            createElement(RegistryCapture, { onStore: captureInto(registry) }),
            createElement(Probe),
          ),
        ),
      ),
    );
    // Право sheetNotes управляет только заметками элементов; контекст жив.
    expect(screen.getByTestId('hide-notes')).toHaveTextContent('true');
    expect(screen.getByTestId('read-only')).toHaveTextContent('true');
  });
});

describe('CharacterProvider (владелец листа)', () => {
  it('по умолчанию editMode: false и readOnly: false, setEditMode включает правку', () => {
    render(
      createElement(CharacterProvider, null, createElement(ProviderChildren)),
    );

    expect(screen.getByTestId('edit-mode')).toHaveTextContent('false');
    expect(screen.getByTestId('read-only')).toHaveTextContent('false');

    fireEvent.click(screen.getByTestId('set-edit'));
    expect(screen.getByTestId('edit-mode')).toHaveTextContent('true');
  });

  it('смена pathname сбрасывает editMode в просмотр', () => {
    const view = render(
      createElement(CharacterProvider, null, createElement(ProviderChildren)),
    );

    fireEvent.click(screen.getByTestId('set-edit'));
    expect(screen.getByTestId('edit-mode')).toHaveTextContent('true');

    nav.pathname = '/character/b';
    view.rerender(
      createElement(CharacterProvider, null, createElement(ProviderChildren)),
    );
    expect(screen.getByTestId('edit-mode')).toHaveTextContent('false');
  });

  it('dirty-черновик поднимает hasUnsavedChanges, а flushDirty снимает флаг', () => {
    const handle = createRegistryHandle();
    render(
      createElement(
        CharacterProvider,
        null,
        createElement(ProviderChildren, { handle }),
      ),
    );

    expect(screen.getByTestId('unsaved')).toHaveTextContent('false');

    fireEvent.click(screen.getByTestId('make-dirty'));
    expect(screen.getByTestId('unsaved')).toHaveTextContent('true');

    act(() => handle.current?.flushDirty());
    expect(screen.getByTestId('unsaved')).toHaveTextContent('false');
  });
});
