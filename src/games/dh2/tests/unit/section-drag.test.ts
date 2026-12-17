// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';

import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SheetSaveRegistryProvider } from '@/components/sheets/sheet-save-registry';
import {
  CharacterContext,
  type CharacterContextType,
} from '@/context/characters/context';
import { LanguageProvider } from '@/context/language-context';
import { translations } from '@/lib/i18n/translations';

import { sectionCharacterContext, withChildren } from '@tests/support/sdk-dom';

import dh2En from '../../i18n/en.json';
import { CustomResourceCounter } from '../../sections/custom-resource-counter';
import { EquipmentInventorySection } from '../../sections/equipment-inventory-section';
import { InfoSection } from '../../sections/info-progression-section';
import { SkillsTalentsSection } from '../../sections/skills-talents-section';
import type { DH2Character } from '../../types';
import fixture from '../fixtures/visual';

/**
 * Поведенческий тест секций DH2: ручки перестановки и drop-зоны оружия
 * живут только в режиме правки. В просмотре колонка ручки не резервируется,
 * пустые группы оружия показывают нейтральное сообщение, а состояния и
 * пользовательские ресурсы статичны; вход в правку возвращает ручки,
 * drop-зоны и строки-формы.
 */

vi.mock('next/navigation', () => ({
  usePathname: () => '/character/dh2-drag',
  useRouter: () => ({
    push: () => undefined,
    replace: () => undefined,
    back: () => undefined,
    refresh: () => undefined,
    prefetch: () => undefined,
  }),
}));

const messages: Record<string, string> = { ...translations.en, ...dh2En };

function baseCharacter(overrides: Partial<DH2Character> = {}): DH2Character {
  return { ...fixture, id: 'dh2-drag', ...overrides } as DH2Character;
}

function Host({
  editMode,
  children,
}: {
  editMode: boolean;
  children: ReactNode;
}) {
  const updateCharacter = vi.fn<CharacterContextType['updateCharacter']>();
  return createElement(
    CharacterContext.Provider,
    {
      value: sectionCharacterContext({
        editMode,
        setEditMode: () => undefined,
        readOnly: false,
        hideNotes: false,
        updateCharacter,
      }),
    },
    createElement(
      SheetSaveRegistryProvider,
      null,
      createElement(
        LanguageProvider,
        withChildren({ initialMessages: messages }, children),
      ),
    ),
  );
}

function renderWith(editMode: boolean, child: ReactNode) {
  return render(createElement(Host, withChildren({ editMode }, child)));
}

const sectionProps = {
  isCompactView: false,
  isPhoneView: false,
  activeCompactSection: '',
};

afterEach(() => {
  cleanup();
});

describe('DH2: перетаскивание только в правке', () => {
  it('навыки и таланты: в просмотре нет ручек и колонки под них', () => {
    const character = baseCharacter();
    const props = { ...sectionProps, character };
    const view = renderWith(false, createElement(SkillsTalentsSection, props));
    expect(screen.queryAllByTestId('reorder-handle')).toHaveLength(0);
    expect(
      view.container.querySelectorAll('[data-sortable-id]'),
      'обёртки строк остаются в просмотре',
    ).toHaveLength(character.skills.length + character.talents.length);

    const viewHeader = view.container.querySelectorAll(
      '#skills-section thead th',
    ).length;
    const viewCells = view.container.querySelectorAll(
      '#skills-section tbody tr:first-child td',
    ).length;
    expect(viewHeader).toBeGreaterThan(0);
    expect(viewCells, 'строка таблицы совпадает с заголовком').toBe(viewHeader);
    cleanup();

    const edit = renderWith(true, createElement(SkillsTalentsSection, props));
    expect(screen.getAllByTestId('reorder-handle')).toHaveLength(
      character.skills.length + character.talents.length,
    );
    const editHeader = edit.container.querySelectorAll(
      '#skills-section thead th',
    ).length;
    const editCells = edit.container.querySelectorAll(
      '#skills-section tbody tr:first-child td',
    ).length;
    // Правка добавляет колонку ручки и колонку удаления.
    expect(editHeader).toBe(viewHeader + 2);
    expect(editCells).toBe(editHeader);
  });

  it('оружие: в просмотре пустые группы показывают «No weapons.», в правке это drop-зоны', () => {
    const base = baseCharacter();
    const empty = baseCharacter({
      equipment: {
        ...base.equipment,
        weapons: { melee: [], ranged: [] },
      },
      inventory: [],
      customResources: [],
    });
    const props = { ...sectionProps, character: empty };

    renderWith(false, createElement(EquipmentInventorySection, props));
    expect(screen.getAllByText('No weapons.')).toHaveLength(4);
    expect(screen.queryAllByTestId('drop-zone')).toHaveLength(0);
    expect(screen.queryAllByTestId('reorder-handle')).toHaveLength(0);
    cleanup();

    renderWith(true, createElement(EquipmentInventorySection, props));
    expect(screen.queryAllByText('No weapons.')).toHaveLength(0);
    expect(screen.getAllByTestId('drop-zone')).toHaveLength(4);
  });

  it('оружие и инвентарь: в просмотре ручек нет, в правке они на месте', () => {
    const rich = baseCharacter();
    const props = { ...sectionProps, character: rich };
    const view = renderWith(
      false,
      createElement(EquipmentInventorySection, props),
    );
    expect(screen.queryAllByTestId('reorder-handle')).toHaveLength(0);
    expect(screen.queryAllByTestId('drop-zone')).toHaveLength(0);
    // Снаряжённые группы полны, пустые «не экипировано» — по сообщению.
    expect(screen.getAllByText('No weapons.')).toHaveLength(2);
    // Заголовок инвентаря выровнен по названию под чекбоксом «потеряно»,
    // без отступа под отсутствующую ручку.
    expect(
      view.container.querySelector('#inventory-section span.pl-6')?.textContent,
    ).toContain('Items');
    cleanup();

    renderWith(true, createElement(EquipmentInventorySection, props));
    const melee = screen.getByTestId('melee-weapons');
    const ranged = screen.getByTestId('ranged-weapons');
    expect(within(melee).getAllByTestId('reorder-handle')).toHaveLength(1);
    expect(within(ranged).getAllByTestId('reorder-handle')).toHaveLength(1);
    expect(screen.getAllByTestId('drop-zone')).toHaveLength(2);
    expect(screen.queryAllByText('No weapons.')).toHaveLength(0);
  });

  it('состояния в информации: в просмотре статичны, в правке с ручками', () => {
    const character = baseCharacter({
      conditions: [
        {
          id: 'c1',
          kind: 'corruption',
          name: 'Taint',
          severity: '1',
          effect: 'Whispers',
          notes: '',
          source: 'manual',
        },
        {
          id: 'c2',
          kind: 'disorder',
          name: 'Paranoia',
          severity: '2',
          effect: '',
          notes: '',
          source: 'manual',
        },
      ],
    });
    const props = { ...sectionProps, character };
    renderWith(false, createElement(InfoSection, props));
    expect(screen.queryAllByTestId('condition-entry')).toHaveLength(0);
    expect(screen.queryAllByTestId('reorder-handle')).toHaveLength(0);
    expect(screen.getByText('Taint')).toBeTruthy();
    cleanup();

    renderWith(true, createElement(InfoSection, props));
    expect(screen.getAllByTestId('condition-entry')).toHaveLength(2);
    expect(screen.getAllByTestId('reorder-handle')).toHaveLength(2);
  });

  it('пользовательские ресурсы: ручки только в правке', () => {
    const character = baseCharacter();
    const props = { character, isCompactView: false };

    renderWith(false, createElement(CustomResourceCounter, props));
    const viewBlock = screen.getByTestId('custom-resources');
    expect(within(viewBlock).queryAllByTestId('reorder-handle')).toHaveLength(
      0,
    );
    expect(viewBlock.querySelectorAll('[data-sortable-id]')).toHaveLength(
      (character.customResources ?? []).length,
    );
    cleanup();

    renderWith(true, createElement(CustomResourceCounter, props));
    expect(
      within(screen.getByTestId('custom-resources')).getAllByTestId(
        'reorder-handle',
      ),
    ).toHaveLength((character.customResources ?? []).length);
  });
});
