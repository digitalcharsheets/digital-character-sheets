// @vitest-environment jsdom
import {
  createElement,
  Fragment,
  useCallback,
  useMemo,
  useState,
  type ChangeEvent,
} from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  SheetUnsavedDialog,
  useEditModeControl,
} from '@/components/sheets/sheet-edit-mode';
import { SheetSaveRegistryProvider } from '@/components/sheets/sheet-save-registry';
import {
  CharacterContext,
  type CharacterContextType,
} from '@/context/characters/context';
import { useTranslation } from '@/context/language-context';
import { useSectionDraft } from '@/hooks/use-section-draft';

import {
  captureInto,
  createRegistryHandle,
  RegistryCapture,
  type RegistryHandle,
} from '@tests/support/sdk-dom';

/**
 * Хост-сценарий единого режима правки: `useEditModeControl` + диалог
 * «Сохранить / Не сохранять / Остаться». Проверяем, что выход без dirty
 * происходит сразу, dirty открывает диалог с паузой автосохранения, «Остаться»
 * возобновляет паузу, «Сохранить» досылает черновик через `saveAll`, а
 * «Не сохранять» сбрасывает его без записи. `save → false` оставляет правку
 * открытой, чтобы не потерять ввод.
 */
vi.mock('@/context/language-context', () => {
  const labels: Record<string, string> = {
    'common.edit': 'Edit',
    'common.done': 'Done',
    'common.unsavedChanges': 'Unsaved Changes',
    'common.unsavedChangesDesc': 'There are unsaved changes.',
    'common.stayAndEdit': 'Cancel',
    'common.discardAndContinue': 'Discard Changes',
    'auth.saveAndContinue': 'Save & Continue',
  };
  return {
    useTranslation: () => ({
      t: (key: string) => labels[key] ?? key,
      language: 'en',
      setLanguage: () => undefined,
      tUnsafe: (key: string) => labels[key] ?? key,
      tPlural: (key: string) => labels[key] ?? key,
    }),
  };
});

// Настоящий `character-context.tsx` тянет auth/сеть/роутер; хуку и диалогу
// нужен только сам контекст, поэтому подменяем модуль его лёгкой частью.
vi.mock('@/context/character-context', async () => {
  const actual = await vi.importActual<
    typeof import('@/context/characters/context')
  >('@/context/characters/context');
  return { useCharacterContext: actual.useCharacterContext };
});

type Draft = { value: string };

const source: Draft = { value: 'A' };

function DraftField({
  source: character,
  save,
  autoSaveMs,
}: {
  source: Draft;
  save: (draft: Draft) => boolean | void;
  autoSaveMs: number;
}) {
  const { draft, setDraft, dirty } = useSectionDraft({
    source: character,
    syncKey: 'c1',
    save,
    autoSaveMs,
  });
  return createElement(
    'div',
    null,
    createElement('input', {
      'aria-label': 'draft',
      value: draft.value,
      onChange: (event: ChangeEvent<HTMLInputElement>) =>
        setDraft({ value: event.target.value }),
    }),
    createElement('span', { 'data-testid': 'dirty' }, String(dirty)),
  );
}

function HostBody({
  source: character,
  save,
  autoSaveMs,
}: {
  source: Draft;
  save: (draft: Draft) => boolean | void;
  autoSaveMs: number;
}) {
  const { t } = useTranslation();
  const control = useEditModeControl();
  return createElement(
    Fragment,
    null,
    createElement(
      'button',
      {
        type: 'button',
        'aria-pressed': control.editMode,
        onClick: control.toggleEditMode,
      },
      control.editMode ? t('common.done') : t('common.edit'),
    ),
    createElement(DraftField, { source: character, save, autoSaveMs }),
    createElement(SheetUnsavedDialog, {
      open: control.pendingExit,
      onSave: control.confirmSave,
      onDiscard: control.confirmDiscard,
      onStay: control.stay,
    }),
  );
}

/** Обвязка как в шапке: контекст с editMode, провайдер реестра, тумблер и диалог. */
function Host({
  save,
  autoSaveMs,
  initialEditMode,
  handle,
  initialSource = source,
}: {
  save: (draft: Draft) => boolean | void;
  autoSaveMs: number;
  initialEditMode: boolean;
  handle?: RegistryHandle;
  initialSource?: Draft;
}) {
  const [editMode, setEditModeState] = useState(initialEditMode);
  // Хост обновляет серверный снимок после успешного save: секция получает
  // новый source и остаётся чистой. `false` от save снимок не меняет.
  const [character, setCharacter] = useState<Draft>(initialSource);
  const setEditMode = useCallback((value: boolean) => {
    setEditModeState(value);
  }, []);
  const commit = useCallback(
    (draft: Draft) => {
      const result = save(draft);
      if (result !== false) setCharacter(draft);
      return result;
    },
    [save],
  );
  const contextValue = useMemo(
    () => ({ editMode, setEditMode }) as unknown as CharacterContextType,
    [editMode, setEditMode],
  );

  return createElement(
    CharacterContext.Provider,
    { value: contextValue },
    createElement(
      SheetSaveRegistryProvider,
      null,
      handle
        ? createElement(RegistryCapture, { onStore: captureInto(handle) })
        : null,
      createElement(HostBody, { save: commit, autoSaveMs, source: character }),
    ),
  );
}

function renderHost(
  save: (draft: Draft) => boolean | void,
  options: {
    initialEditMode?: boolean;
    handle?: RegistryHandle;
    autoSaveMs?: number;
  } = {},
) {
  return render(
    createElement(Host, {
      save,
      autoSaveMs: options.autoSaveMs ?? 50,
      initialEditMode: options.initialEditMode ?? true,
      handle: options.handle,
    }),
  );
}

function toggleButton() {
  return screen.getByRole('button', { name: /^(Edit|Done)$/ });
}

function changeDraft(value: string) {
  fireEvent.change(screen.getByLabelText('draft'), { target: { value } });
}

function openExitDialog() {
  changeDraft('B');
  fireEvent.click(toggleButton());
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('useEditModeControl: выход из правки', () => {
  it('без dirty выходит сразу, без диалога; тумблер отражает aria-pressed', () => {
    const save = vi.fn<(draft: Draft) => void>();
    renderHost(save, { initialEditMode: false });

    expect(toggleButton()).toHaveTextContent('Edit');
    expect(toggleButton()).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(toggleButton());
    expect(toggleButton()).toHaveTextContent('Done');
    expect(toggleButton()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    fireEvent.click(toggleButton());
    expect(toggleButton()).toHaveTextContent('Edit');
    expect(toggleButton()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('с dirty открывает диалог, ставит автосохранение на паузу; «Остаться» возобновляет паузу', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const save = vi.fn<(draft: Draft) => void>();
    renderHost(save);
    openExitDialog();

    expect(screen.getByText('Unsaved Changes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Discard Changes' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Save & Continue' }),
    ).toBeInTheDocument();

    // Таймер и focusout в паузе не записывают черновик до решения.
    act(() => {
      vi.advanceTimersByTime(200);
    });
    act(() => {
      document.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(save).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(toggleButton()).toHaveTextContent('Done');
    expect(toggleButton()).toHaveAttribute('aria-pressed', 'true');

    // «Остаться» перезапускает паузу для dirty-черновика.
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ value: 'B' });
    expect(screen.getByTestId('dirty')).toHaveTextContent('false');
  });

  it('«Сохранить» досылает черновик через saveAll, сбрасывает dirty и выходит из правки', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const save = vi.fn<(draft: Draft) => void>();
    renderHost(save);
    openExitDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Save & Continue' }));

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ value: 'B' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(toggleButton()).toHaveTextContent('Edit');
    expect(toggleButton()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('draft')).toHaveValue('B');
    expect(screen.getByTestId('dirty')).toHaveTextContent('false');

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('«Не сохранять» сбрасывает черновик без записи и выходит из правки', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const save = vi.fn<(draft: Draft) => void>();
    renderHost(save);
    openExitDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Discard Changes' }));

    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(toggleButton()).toHaveTextContent('Edit');
    expect(toggleButton()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('draft')).toHaveValue('A');
    expect(screen.getByTestId('dirty')).toHaveTextContent('false');

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(save).not.toHaveBeenCalled();
  });
});

describe('useEditModeControl: save вернул false', () => {
  it('«Сохранить» оставляет правку открытой, а таймер повторяет попытку', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const save = vi.fn<(draft: Draft) => boolean | void>(() => false);
    renderHost(save);
    openExitDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Save & Continue' }));

    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    // Правка не закрыта: ввод не потерян, диалог можно открыть снова.
    expect(toggleButton()).toHaveTextContent('Done');
    expect(toggleButton()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('draft')).toHaveValue('B');
    expect(screen.getByTestId('dirty')).toHaveTextContent('true');

    save.mockReturnValue(true);
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('dirty')).toHaveTextContent('false');

    // Черновик чист — повторный Done выходит без диалога.
    fireEvent.click(toggleButton());
    expect(toggleButton()).toHaveTextContent('Edit');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});

describe('saveAll из реестра и диалог', () => {
  it('saveAll досылает черновик, не закрывая правку', () => {
    const handle = createRegistryHandle();
    const save = vi.fn<(draft: Draft) => void>();
    renderHost(save, { handle });

    changeDraft('B');
    act(() => handle.current?.saveAll());

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ value: 'B' });
    expect(toggleButton()).toHaveTextContent('Done');
    expect(screen.getByTestId('dirty')).toHaveTextContent('false');
  });

  it('Escape в диалоге трактуется как «Остаться»', () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    const onStay = vi.fn();
    render(
      createElement(SheetUnsavedDialog, {
        open: true,
        onSave,
        onDiscard,
        onStay,
      }),
    );

    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });

    expect(onStay).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
  });
});
