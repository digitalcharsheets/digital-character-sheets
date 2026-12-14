// @vitest-environment jsdom
import {
  createElement,
  Fragment,
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import { SheetSaveRegistryProvider } from '@/components/sheets/sheet-save-registry';
import {
  CharacterContext,
  type CharacterContextType,
} from '@/context/characters/context';
import { LanguageProvider } from '@/context/language-context';
import { translations } from '@/lib/i18n/translations';

import {
  captureInto,
  createRegistryHandle,
  RegistryCapture,
  sectionCharacterContext,
  withChildren,
  type RegistryHandle,
} from '@tests/support/sdk-dom';

import dndEn from '../../i18n/en.json';
import { DndAttunementSection } from '../../sections/attunement-section';
import type { AttunementItem } from '../../types';

/**
 * Поведенческий тест настройки предметов: в просмотре нет полей ввода, Add
 * включает общую правку и кладёт пустую строку в черновик (в лист она не
 * уходит), правка автосохраняется по паузе и через `saveAll`, а `discardAll`
 * убирает пустой Add. Гостю (`readOnly`) Add и чекбоксы недоступны.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/character/dnd-sdk',
  useRouter: () => ({
    push: () => undefined,
    replace: () => undefined,
    back: () => undefined,
    refresh: () => undefined,
    prefetch: () => undefined,
  }),
}));

const messages: Record<string, string> = { ...translations.en, ...dndEn };

const attunedLabel = messages['dnd.attuned'];
const addLabel = messages['common.add'];
const newItemPlaceholder = messages['dnd.newItemPlaceholder'];

const characterId = 'dnd-sdk';

const initialItems: AttunementItem[] = [
  { id: 'att-1', description: 'Ring of Protection', attuned: true },
  { id: 'att-2', description: 'Cloak of Elvenkind', attuned: false },
];

type UpdateCharacter = CharacterContextType['updateCharacter'];
type UpdateCharacterMock = Mock<UpdateCharacter>;

type CharacterPatch = { attunementItems?: AttunementItem[] };

function patchOf(
  updateCharacter: UpdateCharacterMock,
  call = 0,
): CharacterPatch {
  return (
    (updateCharacter.mock.calls[call]?.[1] as unknown as
      CharacterPatch | undefined) ?? {}
  );
}

function SdkHost({
  updateCharacter,
  handle,
  initialEditMode = false,
  readOnly = false,
  children,
}: {
  updateCharacter: UpdateCharacter;
  handle?: RegistryHandle;
  initialEditMode?: boolean;
  readOnly?: boolean;
  children?: ReactNode;
}) {
  const [editMode, setEditModeState] = useState(initialEditMode);
  const setEditMode = useCallback((value: boolean) => {
    setEditModeState(value);
  }, []);
  const value = useMemo(
    () =>
      sectionCharacterContext({
        editMode,
        setEditMode,
        readOnly,
        hideNotes: true,
        updateCharacter,
      }),
    [editMode, setEditMode, readOnly, updateCharacter],
  );

  return createElement(
    CharacterContext.Provider,
    { value },
    createElement(
      SheetSaveRegistryProvider,
      null,
      handle
        ? createElement(RegistryCapture, { onStore: captureInto(handle) })
        : null,
      createElement(
        LanguageProvider,
        withChildren(
          { initialMessages: messages },
          createElement(Fragment, null, children),
        ),
      ),
    ),
  );
}

function renderSection(
  options: {
    handle?: RegistryHandle;
    initialEditMode?: boolean;
    readOnly?: boolean;
  } = {},
) {
  const updateCharacter = vi.fn<UpdateCharacter>();
  render(
    createElement(
      SdkHost,
      {
        updateCharacter,
        handle: options.handle,
        initialEditMode: options.initialEditMode,
        readOnly: options.readOnly,
      },
      createElement(DndAttunementSection, {
        characterId,
        initialItems,
      }),
    ),
  );
  return { updateCharacter };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('dnd5e: DndAttunementSection', () => {
  it('в просмотре нет полей ввода; Add включает правку, пустая строка не уходит в лист и сбрасывается discardAll', () => {
    const handle = createRegistryHandle();
    const { updateCharacter } = renderSection({ handle });

    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.getByText('Ring of Protection')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: addLabel }));

    // Правка включилась: два существующих поля, пустая строка и поле нового.
    const inputs = screen.getAllByRole('textbox');
    expect(inputs).toHaveLength(4);
    expect(inputs[2]).toHaveValue('');
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    expect(updateCharacter).not.toHaveBeenCalled();
    expect(handle.current?.hasDirty()).toBe(false);

    act(() => handle.current?.discardAll());

    // Пустая строка исчезла, черновик вернулся к source.
    expect(screen.getAllByRole('textbox')).toHaveLength(3);
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(updateCharacter).not.toHaveBeenCalled();
  });

  it('readOnly: Add скрыт, чекбоксы заблокированы, полей ввода нет', () => {
    const { updateCharacter } = renderSection({ readOnly: true });

    expect(screen.queryByRole('button', { name: addLabel })).toBeNull();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes[0]).toBeDisabled();
    fireEvent.click(checkboxes[0]!);
    expect(updateCharacter).not.toHaveBeenCalled();
  });

  it('в правке изменение уходит по паузе и saveAll; новый предмет добавляется в черновик', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const handle = createRegistryHandle();
    const { updateCharacter } = renderSection({
      handle,
      initialEditMode: true,
    });

    const inputs = screen.getAllByRole('textbox');
    expect(inputs).toHaveLength(3);
    fireEvent.change(inputs[0]!, { target: { value: 'Ring of Fire' } });
    expect(handle.current?.hasDirty()).toBe(true);
    expect(updateCharacter).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(updateCharacter).toHaveBeenCalledTimes(1);
    expect(updateCharacter.mock.calls[0]?.[0]).toBe(characterId);
    const firstPatch = patchOf(updateCharacter, 0).attunementItems ?? [];
    expect(firstPatch).toHaveLength(2);
    expect(firstPatch[0]).toMatchObject({
      id: 'att-1',
      description: 'Ring of Fire',
      attuned: true,
    });

    // saveAll досылает правку до паузы.
    fireEvent.change(screen.getAllByRole('textbox')[1]!, {
      target: { value: 'Cloak of Shadows' },
    });
    act(() => handle.current?.saveAll());
    expect(updateCharacter).toHaveBeenCalledTimes(2);
    expect(patchOf(updateCharacter, 1).attunementItems?.[1]).toMatchObject({
      id: 'att-2',
      description: 'Cloak of Shadows',
    });
    expect(handle.current?.hasDirty()).toBe(false);

    // Add в правке с непустым названием добавляет предмет в черновик и
    // сохраняется по паузе.
    fireEvent.change(screen.getByPlaceholderText(newItemPlaceholder), {
      target: { value: 'Amulet of Health' },
    });
    fireEvent.click(screen.getByRole('button', { name: addLabel }));
    expect(handle.current?.hasDirty()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(updateCharacter).toHaveBeenCalledTimes(3);
    const added = patchOf(updateCharacter, 2).attunementItems ?? [];
    expect(added).toHaveLength(3);
    expect(added[2]).toMatchObject({
      description: 'Amulet of Health',
      attuned: false,
    });
    expect(handle.current?.hasDirty()).toBe(false);
  });

  it('discardAll откатывает правку и не вызывает save', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const handle = createRegistryHandle();
    const { updateCharacter } = renderSection({
      handle,
      initialEditMode: true,
    });

    const inputs = screen.getAllByRole('textbox');
    fireEvent.change(inputs[1]!, { target: { value: 'Changed' } });
    expect(handle.current?.hasDirty()).toBe(true);
    act(() => handle.current?.discardAll());

    expect(updateCharacter).not.toHaveBeenCalled();
    expect(handle.current?.hasDirty()).toBe(false);
    expect(screen.getAllByRole('textbox')[1]).toHaveValue('Cloak of Elvenkind');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(updateCharacter).not.toHaveBeenCalled();
  });

  it('быстрое переключение настройки в просмотре пишется сразу', () => {
    const handle = createRegistryHandle();
    const { updateCharacter } = renderSection({ handle });

    const [, second] = screen.getAllByRole('checkbox');
    fireEvent.click(second!);

    expect(updateCharacter).toHaveBeenCalledTimes(1);
    const items = patchOf(updateCharacter, 0).attunementItems ?? [];
    expect(items[1]).toMatchObject({ id: 'att-2', attuned: true });
    expect(handle.current?.hasDirty()).toBe(false);
    // Это быстрое действие, а не правка: режим не переключается.
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(
      screen.getAllByRole('checkbox', { name: attunedLabel }),
    ).toHaveLength(2);
  });
});
