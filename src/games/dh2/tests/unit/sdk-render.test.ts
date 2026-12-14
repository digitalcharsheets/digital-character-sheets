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

import { createDh2Demo } from '../../demo';
import dh2En from '../../i18n/en.json';
import { CharacteristicsSection } from '../../sections/characteristics-section';
import type { DH2Character } from '../../types';

/**
 * Поведенческий тест характеристик 2-й редакции: в просмотре нет полей ввода,
 * быстрые действия (ступени апгрейда и шаг Влияния) пишут сразу; в правке
 * черновик копится и уходит по паузе/`saveAll`, `discardAll` откатывает.
 * Десятая характеристика (influence) приходит из возможностей редакции.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/character/dh2-sdk',
  useRouter: () => ({
    push: () => undefined,
    replace: () => undefined,
    back: () => undefined,
    refresh: () => undefined,
    prefetch: () => undefined,
  }),
}));

const messages: Record<string, string> = { ...translations.en, ...dh2En };

function makeCharacter(): DH2Character {
  return { ...createDh2Demo(), id: 'dh2-sdk' };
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
  children,
}: {
  updateCharacter: UpdateCharacter;
  handle?: RegistryHandle;
  initialEditMode?: boolean;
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
        hideNotes: true,
        updateCharacter,
      }),
    [editMode, setEditMode, updateCharacter],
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
  options: { handle?: RegistryHandle; initialEditMode?: boolean } = {},
) {
  const character = makeCharacter();
  const updateCharacter = vi.fn<UpdateCharacter>();
  render(
    createElement(
      SdkHost,
      {
        updateCharacter,
        handle: options.handle,
        initialEditMode: options.initialEditMode,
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

describe('dh2: CharacteristicsSection', () => {
  it('в просмотре нет полей ввода, апгрейд и шаг Влияния пишутся сразу', () => {
    const handle = createRegistryHandle();
    const { character, updateCharacter } = renderSection({ handle });

    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    const checkboxes = screen.getAllByRole('checkbox');
    // Девять обычных характеристик по пять ступеней; у Влияния ступеней нет.
    expect(checkboxes).toHaveLength(9 * 5);

    fireEvent.click(checkboxes[0]!);
    expect(updateCharacter).toHaveBeenCalledTimes(1);
    expect(updateCharacter.mock.calls[0]?.[0]).toBe(character.id);
    expect(patchOf(updateCharacter, 0).statUpgrades?.weaponSkill?.[0]).toBe(
      true,
    );
    expect(handle.current?.hasDirty()).toBe(false);

    fireEvent.click(screen.getByTestId('influence-increase'));
    expect(updateCharacter).toHaveBeenCalledTimes(2);
    expect(patchOf(updateCharacter, 1).stats?.influence).toBe(
      (character.stats.influence ?? 0) + 1,
    );
    expect(handle.current?.hasDirty()).toBe(false);
  });

  it('в правке поля появляются, черновик уходит по паузе и saveAll, discardAll откатывает', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const handle = createRegistryHandle();
    const { updateCharacter } = renderSection({
      handle,
      initialEditMode: true,
    });

    const spinbuttons = screen.getAllByRole('spinbutton');
    expect(spinbuttons).toHaveLength(10);
    const first = spinbuttons[0] as HTMLInputElement;
    const nextValue = String(Number(first.value) + 1);
    fireEvent.change(first, { target: { value: nextValue } });
    expect(handle.current?.hasDirty()).toBe(true);
    expect(updateCharacter).not.toHaveBeenCalled();

    // Апгрейд в правке — в черновик, а не сразу в лист.
    fireEvent.click(screen.getAllByRole('checkbox')[0]!);
    expect(updateCharacter).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(updateCharacter).toHaveBeenCalledTimes(1);
    const patch = patchOf(updateCharacter, 0);
    expect(patch.stats?.weaponSkill).toBe(Number(nextValue));
    expect(patch.statUpgrades?.weaponSkill?.[0]).toBe(true);
    expect(handle.current?.hasDirty()).toBe(false);

    // saveAll досылает накопленное до паузы.
    const second = screen.getAllByRole('spinbutton')[1] as HTMLInputElement;
    const secondNext = String(Number(second.value) + 1);
    fireEvent.change(second, { target: { value: secondNext } });
    act(() => handle.current?.saveAll());
    expect(updateCharacter).toHaveBeenCalledTimes(2);
    expect(patchOf(updateCharacter, 1).stats?.ballisticSkill).toBe(
      Number(secondNext),
    );
    expect(handle.current?.hasDirty()).toBe(false);

    // discardAll возвращает черновик к source и не вызывает save.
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
