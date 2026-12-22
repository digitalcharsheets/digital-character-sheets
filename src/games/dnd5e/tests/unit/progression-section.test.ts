// @vitest-environment jsdom
import { createElement, useCallback, useMemo, useState } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { CharacterContext } from '@/context/characters/context';
import { LanguageProvider } from '@/context/language-context';
import { translations } from '@/lib/i18n/translations';

import { sectionCharacterContext, withChildren } from '@tests/support/sdk-dom';

import { DND_CLASS_NAMES } from '../../classes';
import dndEn from '../../i18n/en.json';
import type { MulticlassStats, ProgressionData } from '../../progression-rules';
import { DndProgressionSection } from '../../sections/progression-section';

/**
 * ─── LANDMARK: MULTICLASS PICKER ───────────────────────────────────────────
 * Тумблер мультикласса доступен при любом уровне и характеристиках, сам
 * класс не выбирается, а список показывает точные требования (в том числе
 * «и»/«или» из таблицы PHB).
 */

const messages: Record<string, string> = { ...translations.en, ...dndEn };

const LOW_STATS: MulticlassStats = {
  strength: 8,
  dexterity: 8,
  constitution: 8,
  intelligence: 8,
  wisdom: 8,
  charisma: 8,
};

const STRENGTH_ONLY: MulticlassStats = {
  ...LOW_STATS,
  strength: 13,
};

function progression(
  overrides: Partial<ProgressionData> = {},
): ProgressionData {
  return {
    characterClass: 'Wizard',
    level: 3,
    experiencePoints: 900,
    isMulticlass: false,
    multiclasses: [],
    ...overrides,
  };
}

interface HarnessProps {
  initial: ProgressionData;
  stats: MulticlassStats;
  initialEditMode?: boolean;
  readOnly?: boolean;
  onChange?: (data: ProgressionData) => void;
  onFlush?: () => void;
}

/** Контролируемая обёртка: секция пишет черновик пропсом, тест видит его. */
function Harness({
  initial,
  stats,
  initialEditMode = false,
  readOnly = false,
  onChange,
  onFlush,
}: HarnessProps) {
  const [data, setData] = useState(initial);
  const [editMode, setEditModeState] = useState(initialEditMode);
  const [expToCount, setExpToCount] = useState(0);
  const setEditMode = useCallback((value: boolean) => {
    setEditModeState(value);
  }, []);
  const setProgressionData = useCallback(
    (next: ProgressionData) => {
      setData(next);
      onChange?.(next);
    },
    [onChange],
  );
  const context = useMemo(
    () =>
      sectionCharacterContext({
        editMode,
        setEditMode,
        readOnly,
        updateCharacter: vi.fn(),
      }),
    [editMode, setEditMode, readOnly],
  );

  return createElement(
    CharacterContext.Provider,
    { value: context },
    createElement(
      LanguageProvider,
      withChildren(
        { initialMessages: messages },
        createElement(DndProgressionSection, {
          progressionData: data,
          setProgressionData,
          flushProgression: onFlush ?? vi.fn(),
          expToCount,
          setExpToCount,
          stats,
        }),
      ),
    ),
  );
}

/** Клик по заголовку строки раскрывает список веток (чекбокс только флаг). */
function openMulticlassList() {
  fireEvent.click(screen.getByText(/^Multiclass/));
}

function renderSection(props: HarnessProps): { latest: () => ProgressionData } {
  let latest = props.initial;
  render(
    createElement(Harness, {
      ...props,
      onChange: (next) => {
        latest = next;
        props.onChange?.(next);
      },
    }),
  );
  return { latest: () => latest };
}

/** Radix Select в jsdom: без этих методов указатель/скролл падают. */
beforeAll(() => {
  Element.prototype.scrollIntoView = () => undefined;
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
});

afterEach(() => {
  cleanup();
});

describe('dnd5e: выбор класса мультикласса', () => {
  it('тумблер доступен на 1-м уровне при низких характеристиках и не выбирает класс сам', () => {
    const { latest } = renderSection({
      initial: progression({ level: 1, experiencePoints: 0 }),
      stats: LOW_STATS,
      initialEditMode: true,
    });

    const toggle = screen.getByRole('checkbox', { name: 'Multiclass' });
    expect(toggle).not.toBeDisabled();

    fireEvent.click(toggle);

    expect(latest().isMulticlass).toBe(true);
    expect(latest().multiclasses).toEqual([]);
    expect(
      screen.getByRole('button', { name: 'Add Class' }),
    ).toBeInTheDocument();
  });

  it('readOnly по-прежнему блокирует тумблер', () => {
    renderSection({
      initial: progression({ level: 1, experiencePoints: 0 }),
      stats: LOW_STATS,
      readOnly: true,
    });

    expect(screen.getByRole('checkbox', { name: 'Multiclass' })).toBeDisabled();
  });

  it('«Добавить класс» создаёт строку с пустым классом, без автоподстановки', () => {
    const { latest } = renderSection({
      initial: progression({
        isMulticlass: true,
        multiclasses: [],
      }),
      stats: STRENGTH_ONLY,
      initialEditMode: true,
    });

    openMulticlassList();
    fireEvent.click(screen.getByRole('button', { name: 'Add Class' }));

    expect(latest().multiclasses).toEqual([
      { class: '', level: 1, isDisabled: false },
    ]);
    // В строке — placeholder, а не первый подходящий класс (Barbarian).
    const rowSelect = screen.getAllByRole('combobox')[1]!;
    expect(rowSelect).toHaveTextContent('Select a class');
    expect(rowSelect).not.toHaveTextContent('Barbarian');
  });

  it('список показывает требования классов и не даёт выбрать неподходящий', () => {
    const { latest } = renderSection({
      initial: progression({
        isMulticlass: true,
        multiclasses: [{ class: '', level: 1, isDisabled: false }],
      }),
      stats: STRENGTH_ONLY,
      initialEditMode: true,
    });

    openMulticlassList();
    const rowSelect = screen.getAllByRole('combobox')[1]!;
    fireEvent.pointerDown(rowSelect, {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
      pointerId: 1,
    });

    const listbox = screen.getByRole('listbox');
    const paladin = within(listbox).getByRole('option', { name: 'Paladin' });
    expect(paladin).toHaveAttribute('aria-disabled', 'true');
    expect(paladin).toHaveTextContent('Strength 13 and Charisma 13');
    expect(paladin).toHaveAccessibleDescription('Strength 13 and Charisma 13');

    const fighter = within(listbox).getByRole('option', { name: 'Fighter' });
    expect(fighter).not.toHaveAttribute('aria-disabled', 'true');
    expect(fighter).toHaveTextContent('Strength 13 or Dexterity 13');

    // Подходящий класс выбирается, и в строку попадает именно он.
    fireEvent.click(fighter);
    expect(latest().multiclasses[0]).toMatchObject({ class: 'Fighter' });
    // В выбранном значении — только класс, без текста требования.
    const trigger = screen.getAllByRole('combobox')[1]!;
    expect(trigger).toHaveTextContent('Fighter');
    expect(trigger).not.toHaveTextContent('Strength 13 or Dexterity 13');
  });

  it('в просмотре тумблер сохраняет сразу, а Add включает правку', () => {
    const onFlush = vi.fn();
    const { latest } = renderSection({
      initial: progression({ level: 1, experiencePoints: 0 }),
      stats: LOW_STATS,
      onFlush,
    });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Multiclass' }));

    expect(onFlush).toHaveBeenCalledTimes(1);
    expect(latest().isMulticlass).toBe(true);
    expect(latest().multiclasses).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Add Class' }));

    expect(latest().multiclasses).toEqual([
      { class: '', level: 1, isDisabled: false },
    ]);
    // Правка включилась: появился select ветки с placeholder.
    expect(screen.getAllByRole('combobox')[1]).toHaveTextContent(
      'Select a class',
    );
  });

  it('при низких характеристиках все классы списка disabled, но Add работает', () => {
    const { latest } = renderSection({
      initial: progression({ level: 2, isMulticlass: true }),
      stats: LOW_STATS,
      initialEditMode: true,
    });

    openMulticlassList();
    fireEvent.click(screen.getByRole('button', { name: 'Add Class' }));
    expect(latest().multiclasses).toEqual([
      { class: '', level: 1, isDisabled: false },
    ]);

    const rowSelect = screen.getAllByRole('combobox')[1]!;
    fireEvent.pointerDown(rowSelect, {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
      pointerId: 1,
    });
    const options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options).toHaveLength(DND_CLASS_NAMES.length);
    for (const option of options) {
      expect(option).toHaveAttribute('aria-disabled', 'true');
    }
  });

  it('на 1-м уровне пустая ветка не отключается, а выбранный класс — да', () => {
    const { latest } = renderSection({
      initial: progression({
        level: 1,
        experiencePoints: 0,
        isMulticlass: true,
      }),
      stats: STRENGTH_ONLY,
      initialEditMode: true,
    });

    openMulticlassList();
    fireEvent.click(screen.getByRole('button', { name: 'Add Class' }));
    expect(latest().multiclasses).toEqual([
      { class: '', level: 1, isDisabled: false },
    ]);

    const rowSelect = screen.getAllByRole('combobox')[1]!;
    fireEvent.pointerDown(rowSelect, {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
      pointerId: 1,
    });
    const barbarian = within(screen.getByRole('listbox')).getByRole('option', {
      name: 'Barbarian',
    });
    fireEvent.click(barbarian);

    // На 1-м уровне ветка не помещается в бюджет и уходит в paused, чтобы
    // лист не нарушал инвариант «хотя бы один уровень основному классу».
    expect(latest().multiclasses[0]).toMatchObject({
      class: 'Barbarian',
      isDisabled: true,
    });
  });
});

describe('dnd5e: «Опыт к начислению» (UI-51/DQ-X2)', () => {
  it('в просмотре поле и Add experience работают сразу и досылают черновик', () => {
    const onFlush = vi.fn();
    const { latest } = renderSection({
      initial: progression({ level: 7, experiencePoints: 23000 }),
      stats: LOW_STATS,
      onFlush,
    });

    expect(screen.getByText('EXP to add')).toBeVisible();
    expect(screen.queryByText('EXP to Count')).toBeNull();
    const button = screen.getByRole('button', { name: 'Add experience' });
    expect(button).toBeDisabled();

    const field = screen.getByRole('spinbutton', { name: 'EXP to add' });
    fireEvent.change(field, { target: { value: '11000' } });
    expect(button).not.toBeDisabled();

    fireEvent.click(button);
    expect(latest().experiencePoints).toBe(34000);
    expect(latest().level).toBe(8);
    expect(onFlush).toHaveBeenCalledTimes(1);
    expect((field as HTMLInputElement).value).toBe('0');
  });

  it('в правке добавляет опыт в черновик и не досылает его до выхода', () => {
    const onFlush = vi.fn();
    const { latest } = renderSection({
      initial: progression({ level: 7, experiencePoints: 23000 }),
      stats: LOW_STATS,
      initialEditMode: true,
      onFlush,
    });

    fireEvent.change(screen.getByRole('spinbutton', { name: 'EXP to add' }), {
      target: { value: '100' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add experience' }));
    expect(latest().experiencePoints).toBe(23100);
    expect(onFlush).not.toHaveBeenCalled();
  });

  it('в read-only блок скрыт, а сумма опыта остаётся', () => {
    renderSection({
      initial: progression({ level: 7, experiencePoints: 23000 }),
      stats: LOW_STATS,
      readOnly: true,
    });

    expect(screen.queryByText('EXP to add')).toBeNull();
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add experience' })).toBeNull();
    expect(screen.getByText('Experience Points')).toBeVisible();
  });
});
