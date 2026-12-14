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

import { createSandboxDemo } from '../../demo';
import sandboxEn from '../../i18n/en.json';
import { CollectionSection } from '../../sections/collection-section';
import { CompanionSection } from '../../sections/companion-section';
import { ConditionsSection } from '../../sections/conditions-section';
import { InfoSection } from '../../sections/info-section';
import type { SandboxCharacter } from '../../types';

/**
 * Поведенческий тест секций песочницы на SDK 2.0: просмотр без полей ввода,
 * общая правка (`editMode`), автосохранение черновика, `saveAll` реестра и
 * сброс пустых Add через `discardAll`. Секции монтируются под настоящими
 * `CharacterContext`/`SheetSaveRegistryProvider`/`LanguageProvider`; мутации
 * ловит шпион `updateCharacter`.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/character/sandbox-sdk',
  useRouter: () => ({
    push: () => undefined,
    replace: () => undefined,
    back: () => undefined,
    refresh: () => undefined,
    prefetch: () => undefined,
  }),
}));

const messages: Record<string, string> = { ...translations.en, ...sandboxEn };

const rankLabel = messages['sandbox.rank'];
const nameLabel = messages['common.name'];
const addItemLabel = messages['sandbox.addItem'];
const addConditionLabel = messages['sandbox.addCondition'];

function makeCharacter(): SandboxCharacter {
  return { ...createSandboxDemo(), id: 'sandbox-sdk' };
}

type UpdateCharacter = CharacterContextType['updateCharacter'];
type UpdateCharacterMock = Mock<UpdateCharacter>;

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

type CharacterPatch = {
  items?: { name: string }[];
  carryWeight?: number;
  rank?: string;
  origin?: string;
  role?: string;
  conditions?: { name: string }[];
  companion?: { id: string; name: string; kind: string; notes?: string };
};

function patchOf(
  updateCharacter: UpdateCharacterMock,
  call = 0,
): CharacterPatch {
  return (
    (updateCharacter.mock.calls[call]?.[1] as unknown as
      CharacterPatch | undefined) ?? {}
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('sandbox: InfoSection', () => {
  it('в просмотре показывает значения без полей ввода', () => {
    const character = makeCharacter();
    const updateCharacter = vi.fn<UpdateCharacter>();
    render(
      createElement(
        SdkHost,
        { updateCharacter },
        createElement(InfoSection, { character }),
      ),
    );

    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.getByText(character.rank)).toBeInTheDocument();
    expect(screen.getByText(character.origin)).toBeInTheDocument();
    expect(updateCharacter).not.toHaveBeenCalled();
  });

  it('в правке изменение уходит по паузе, saveAll досылает, discardAll откатывает', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const character = makeCharacter();
    const updateCharacter = vi.fn<UpdateCharacter>();
    const handle = createRegistryHandle();
    render(
      createElement(
        SdkHost,
        { updateCharacter, handle, initialEditMode: true },
        createElement(InfoSection, { character }),
      ),
    );

    const rankInput = screen.getByLabelText(rankLabel);
    fireEvent.change(rankInput, { target: { value: 'Hero' } });
    expect(handle.current?.hasDirty()).toBe(true);
    expect(updateCharacter).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(updateCharacter).toHaveBeenCalledTimes(1);
    expect(updateCharacter.mock.calls[0]?.[0]).toBe(character.id);
    expect(patchOf(updateCharacter, 0)).toEqual({
      rank: 'Hero',
      origin: character.origin,
      role: character.role,
    });
    expect(handle.current?.hasDirty()).toBe(false);

    // origin/role выбраны при создании — в правке они заблокированы, поэтому
    // второй патч проверяем по рангу.
    expect(screen.queryByLabelText(messages['sandbox.origin'])).toBeNull();
    expect(screen.getByText(character.origin)).toBeInTheDocument();

    fireEvent.change(rankInput, { target: { value: 'Legend' } });
    act(() => handle.current?.saveAll());
    expect(updateCharacter).toHaveBeenCalledTimes(2);
    expect(patchOf(updateCharacter, 1)).toMatchObject({
      rank: 'Legend',
      origin: character.origin,
      role: character.role,
    });
    expect(handle.current?.hasDirty()).toBe(false);

    fireEvent.change(rankInput, { target: { value: 'Myth' } });
    act(() => handle.current?.discardAll());
    expect(updateCharacter).toHaveBeenCalledTimes(2);
    expect(handle.current?.hasDirty()).toBe(false);
    expect(screen.getByLabelText(rankLabel)).toHaveValue(character.rank);
  });
});

describe('sandbox: CollectionSection', () => {
  it('Add в просмотре включает правку, пустая строка не уходит в лист и сбрасывается discardAll', () => {
    const character = makeCharacter();
    const updateCharacter = vi.fn<UpdateCharacter>();
    const handle = createRegistryHandle();
    render(
      createElement(
        SdkHost,
        { updateCharacter, handle },
        createElement(CollectionSection, { character }),
      ),
    );

    expect(screen.queryAllByLabelText(nameLabel)).toHaveLength(0);
    fireEvent.click(screen.getByTestId('sandbox-add-item'));

    // Правка включилась, в черновике появилась пустая строка.
    const names = screen.getAllByLabelText(nameLabel);
    expect(names).toHaveLength(character.items.length + 1);
    expect(names.at(-1)).toHaveValue('');
    expect(updateCharacter).not.toHaveBeenCalled();
    expect(handle.current?.hasDirty()).toBe(false);

    act(() => handle.current?.discardAll());
    expect(screen.getAllByLabelText(nameLabel)).toHaveLength(
      character.items.length,
    );
    expect(updateCharacter).not.toHaveBeenCalled();
  });

  it('в правке изменение уходит по паузе, discardAll возвращает к source', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const character = makeCharacter();
    const updateCharacter = vi.fn<UpdateCharacter>();
    const handle = createRegistryHandle();
    render(
      createElement(
        SdkHost,
        { updateCharacter, handle, initialEditMode: true },
        createElement(CollectionSection, { character }),
      ),
    );

    const first = screen.getAllByLabelText(nameLabel)[0];
    fireEvent.change(first, { target: { value: 'Grapple' } });
    expect(handle.current?.hasDirty()).toBe(true);
    expect(updateCharacter).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(updateCharacter).toHaveBeenCalledTimes(1);
    const patch = patchOf(updateCharacter, 0);
    expect(patch.items?.[0]?.name).toBe('Grapple');
    expect(patch.carryWeight).toBe(character.carryWeight);
    expect(handle.current?.hasDirty()).toBe(false);

    fireEvent.change(screen.getAllByLabelText(nameLabel)[0], {
      target: { value: 'Grapple II' },
    });
    act(() => handle.current?.discardAll());
    expect(screen.getAllByLabelText(nameLabel)[0]).toHaveValue(
      character.items[0]?.name,
    );
    expect(updateCharacter).toHaveBeenCalledTimes(1);
  });

  it('readOnly: Add и поля ввода скрыты', () => {
    const character = makeCharacter();
    const updateCharacter = vi.fn<UpdateCharacter>();
    render(
      createElement(
        SdkHost,
        { updateCharacter, readOnly: true },
        createElement(
          'div',
          null,
          createElement(CollectionSection, { character }),
          createElement(InfoSection, { character }),
        ),
      ),
    );

    expect(screen.queryByTestId('sandbox-add-item')).toBeNull();
    expect(screen.queryAllByLabelText(nameLabel)).toHaveLength(0);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.getByText(character.rank)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: addItemLabel }),
    ).not.toBeInTheDocument();
  });
});

describe('sandbox: CompanionSection', () => {
  it('пустой компаньон не сохраняется: Add включает правку, ввод уходит по паузе, discardAll очищает', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const character: SandboxCharacter = {
      ...makeCharacter(),
      companion: undefined,
    };
    const updateCharacter = vi.fn<UpdateCharacter>();
    const handle = createRegistryHandle();
    render(
      createElement(
        SdkHost,
        { updateCharacter, handle },
        createElement(CompanionSection, { character }),
      ),
    );

    expect(
      screen.getByText(messages['sandbox.companionEmpty']),
    ).toBeInTheDocument();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);

    fireEvent.click(screen.getByTestId('sandbox-add-companion'));
    expect(screen.getAllByRole('textbox')).toHaveLength(3);
    // Пустой черновик не пишется и не поднимает dirty.
    expect(updateCharacter).not.toHaveBeenCalled();
    expect(handle.current?.hasDirty()).toBe(false);

    fireEvent.change(screen.getByLabelText(messages['sandbox.companionName']), {
      target: { value: 'Servo-skull' },
    });
    expect(handle.current?.hasDirty()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(updateCharacter).toHaveBeenCalledTimes(1);
    expect(updateCharacter.mock.calls[0]?.[0]).toBe(character.id);
    expect(patchOf(updateCharacter, 0).companion).toMatchObject({
      id: 'companion-1',
      name: 'Servo-skull',
      kind: '',
    });
    expect(handle.current?.hasDirty()).toBe(false);

    fireEvent.change(screen.getByLabelText(messages['sandbox.companionName']), {
      target: { value: 'Cherub' },
    });
    act(() => handle.current?.discardAll());
    expect(updateCharacter).toHaveBeenCalledTimes(1);
    expect(
      screen.getByLabelText(messages['sandbox.companionName']),
    ).toHaveValue('');
  });
});

describe('sandbox: ConditionsSection', () => {
  it('Add в просмотре включает правку и не сохраняет пустую строку; discardAll её убирает', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const character = makeCharacter();
    const updateCharacter = vi.fn<UpdateCharacter>();
    const handle = createRegistryHandle();
    render(
      createElement(
        SdkHost,
        { updateCharacter, handle },
        createElement(ConditionsSection, { character }),
      ),
    );

    expect(screen.getByText('Sprained ankle')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: addConditionLabel }));

    // Правка включилась: у существующей записи и новой пустой строки есть поля.
    expect(screen.getAllByTestId('condition-entry')).toHaveLength(
      character.conditions.length + 1,
    );
    const names = screen.getAllByLabelText(nameLabel);
    expect(names).toHaveLength(character.conditions.length + 1);
    expect(names.at(-1)).toHaveValue('');
    expect(updateCharacter).not.toHaveBeenCalled();
    expect(handle.current?.hasDirty()).toBe(false);
    // Пустая строка не должна ждать паузы и «сохраняться» таймером.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(updateCharacter).not.toHaveBeenCalled();

    act(() => handle.current?.discardAll());
    expect(screen.getAllByTestId('condition-entry')).toHaveLength(
      character.conditions.length,
    );
    expect(screen.getAllByLabelText(nameLabel)).toHaveLength(
      character.conditions.length,
    );
    expect(updateCharacter).not.toHaveBeenCalled();
  });

  it('в правке изменение записи уходит по паузе', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const character = makeCharacter();
    const updateCharacter = vi.fn<UpdateCharacter>();
    const handle = createRegistryHandle();
    render(
      createElement(
        SdkHost,
        { updateCharacter, handle, initialEditMode: true },
        createElement(ConditionsSection, { character }),
      ),
    );

    fireEvent.change(screen.getAllByLabelText(nameLabel)[0], {
      target: { value: 'Broken arm' },
    });
    expect(handle.current?.hasDirty()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(700);
    });

    expect(updateCharacter).toHaveBeenCalledTimes(1);
    const conditions = patchOf(updateCharacter, 0).conditions;
    expect(conditions).toHaveLength(1);
    expect(conditions?.[0]?.name).toBe('Broken arm');
    expect(handle.current?.hasDirty()).toBe(false);
  });
});
