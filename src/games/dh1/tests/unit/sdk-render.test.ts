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

import { createDh1Demo } from '../../demo';
import dh1En from '../../i18n/en.json';
import { CharacteristicsSection } from '../../sections/characteristics-section';
import type { DH1Character } from '../../types';

/**
 * Поведенческий тест секции характеристик на SDK 2.0: в просмотре нет полей
 * ввода, быстрые действия (ступени апгрейда) пишут сразу, а в правке копятся
 * в черновике и уходят по паузе/blur или `saveAll`; `discardAll` возвращает
 * черновик к серверному снимку. Гостю (`readOnly`) быстрые действия закрыты.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/character/dh1-sdk',
  useRouter: () => ({
    push: () => undefined,
    replace: () => undefined,
    back: () => undefined,
    refresh: () => undefined,
    prefetch: () => undefined,
  }),
}));

const messages: Record<string, string> = { ...translations.en, ...dh1En };

function makeCharacter(): DH1Character {
  return { ...createDh1Demo(), id: 'dh1-sdk' };
}

type UpdateCharacter = CharacterContextType['updateCharacter'];
type UpdateCharacterMock = Mock<UpdateCharacter>;

type CharacterPatch = {
  stats?: Record<string, number>;
  statUpgrades?: Record<string, boolean[]>;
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
    character?: DH1Character;
    handle?: RegistryHandle;
    initialEditMode?: boolean;
    readOnly?: boolean;
  } = {},
) {
  const character = options.character ?? makeCharacter();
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
      createElement(CharacteristicsSection, {
        character,
        isCompactView: false,
        isPhoneView: true,
        isSkillsPanelCollapsed: true,
        isEquipmentPanelCollapsed: true,
      }),
    ),
  );
  return { character, updateCharacter };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('dh1: CharacteristicsSection', () => {
  it('в просмотре нет полей ввода, а быстрый апгрейд пишется сразу через updateCharacter', () => {
    const handle = createRegistryHandle();
    const { character, updateCharacter } = renderSection({ handle });

    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(9 * 4);

    fireEvent.click(checkboxes[0]!);
    expect(updateCharacter).toHaveBeenCalledTimes(1);
    expect(updateCharacter.mock.calls[0]?.[0]).toBe(character.id);
    expect(patchOf(updateCharacter, 0).statUpgrades?.weaponSkill).toEqual([
      true,
      false,
      false,
      false,
    ]);
    // Быстрое действие в просмотре не поднимает dirty и не ждёт паузы.
    expect(handle.current?.hasDirty()).toBe(false);
  });

  it('readOnly: чекбоксы заблокированы и быстрые действия не пишут', () => {
    const { updateCharacter } = renderSection({ readOnly: true });

    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes[0]).toBeDisabled();
    fireEvent.click(checkboxes[0]!);
    expect(updateCharacter).not.toHaveBeenCalled();
  });

  it('в правке поля появляются, черновик уходит по паузе и saveAll, discardAll откатывает', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const handle = createRegistryHandle();
    const { updateCharacter } = renderSection({
      handle,
      initialEditMode: true,
    });

    const spinbuttons = screen.getAllByRole('spinbutton');
    expect(spinbuttons).toHaveLength(9);
    const first = spinbuttons[0] as HTMLInputElement;
    const nextValue = String(Number(first.value) + 1);
    fireEvent.change(first, { target: { value: nextValue } });
    expect(handle.current?.hasDirty()).toBe(true);
    expect(updateCharacter).not.toHaveBeenCalled();

    // Ступени апгрейда в правке тоже идут в черновик, а не сразу в лист.
    fireEvent.click(screen.getAllByRole('checkbox')[0]!);
    expect(updateCharacter).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(updateCharacter).toHaveBeenCalledTimes(1);
    const patch = patchOf(updateCharacter, 0);
    expect(patch.stats?.weaponSkill).toBe(Number(nextValue));
    expect(patch.statUpgrades?.weaponSkill).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(handle.current?.hasDirty()).toBe(false);

    // saveAll досылает накопленный черновик до паузы.
    const second = screen.getAllByRole('spinbutton')[1] as HTMLInputElement;
    const secondNext = String(Number(second.value) + 1);
    fireEvent.change(second, { target: { value: secondNext } });
    act(() => handle.current?.saveAll());
    expect(updateCharacter).toHaveBeenCalledTimes(2);
    expect(patchOf(updateCharacter, 1).stats?.ballisticSkill).toBe(
      Number(secondNext),
    );
    expect(handle.current?.hasDirty()).toBe(false);

    // discardAll возвращает черновик к последнему source, не вызывая save.
    const third = screen.getAllByRole('spinbutton')[2] as HTMLInputElement;
    const sourceValue = Number(third.value);
    fireEvent.change(third, {
      target: { value: String(sourceValue + 3) },
    });
    act(() => handle.current?.discardAll());
    expect(updateCharacter).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('spinbutton')[2]).toHaveValue(sourceValue);
    expect(handle.current?.hasDirty()).toBe(false);
  });
});
