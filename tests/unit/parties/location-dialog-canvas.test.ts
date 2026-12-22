// @vitest-environment jsdom
import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  LocationCreateInput,
  LocationUpdateInput,
} from '@/components/parties/layout-client';
import { LocationDialog } from '@/components/parties/location-dialog';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';
import type { SceneBackground, SceneGridUnit } from '@/lib/scene';

import { withChildren } from '@tests/support/sdk-dom';

/**
 * Диалог локации: свой холст при создании и редактировании, переход
 * «пресет → custom → пресет», текстовые поля без 0/NaN, блокировка submit
 * при невалидном вводе и overflow, легаси-холст 200×100 и сброс полей при
 * смене локации.
 */

afterEach(cleanup);

interface EditLocation {
  id: string;
  name: string;
  grid: { unit: SceneGridUnit; size: number };
  background: SceneBackground;
  visibleToPlayers: boolean;
  cols: number;
  rows: number;
  scenes: readonly { sceneId: string; x: number; y: number }[];
}

function location(overrides: Partial<EditLocation> = {}): EditLocation {
  return {
    id: 'loc_AAAAAAAAAA',
    name: 'Custom hall',
    grid: { unit: 'm', size: 1 },
    background: 'stone-dark',
    visibleToPlayers: false,
    cols: 60,
    rows: 40,
    scenes: [],
    ...overrides,
  };
}

function dialogElement({
  mode,
  target,
  scenes,
  onCreate = async () => undefined,
  onUpdate = async () => undefined,
  onOpenChange = () => undefined,
}: {
  mode: 'create' | 'edit';
  target?: EditLocation;
  scenes?: { id: string; name: string; grid: { cols: number; rows: number } }[];
  onCreate?: (input: LocationCreateInput) => Promise<void>;
  onUpdate?: (id: string, input: LocationUpdateInput) => Promise<void>;
  onOpenChange?: (open: boolean) => void;
}) {
  return createElement(
    LanguageProvider,
    withChildren(
      { initialLanguage: 'en' as const, initialMessages: enTranslations },
      createElement(LocationDialog, {
        open: true,
        onOpenChange,
        mode,
        chapterId: 'ch_AAAAAAAAAA',
        chapterName: 'Chapter One',
        location: target,
        scenesCount: target?.scenes.length ?? 0,
        scenes,
        onCreate,
        onUpdate,
      }),
    ),
  );
}

const customBlock = () => screen.getByTestId('location-canvas-custom');
const widthInput = () =>
  screen.getByTestId('location-canvas-width') as HTMLInputElement;
const heightInput = () =>
  screen.getByTestId('location-canvas-height') as HTMLInputElement;
const submitButton = () => screen.getByTestId('location-dialog-submit');
const nameInput = () =>
  screen.getByLabelText('Location name') as HTMLInputElement;
const fill = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });

describe('LocationDialog: свой размер холста', () => {
  it('создание 96×80: поля, custom-заголовок и payload onCreate', async () => {
    const onCreate = vi.fn(async () => undefined);
    const onOpenChange = vi.fn();
    render(dialogElement({ mode: 'create', onCreate, onOpenChange }));

    expect(screen.getByTestId('location-dialog')).toHaveTextContent(
      'New location in “Chapter One”',
    );
    // По умолчанию 48×32: пресет выбран, поля показывают его значения.
    expect(widthInput().value).toBe('48');
    expect(heightInput().value).toBe('32');
    expect(screen.getByTestId('location-canvas-48x32')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(customBlock()).toHaveAttribute('data-selected', 'false');

    fill(nameInput(), 'Gate');
    fill(widthInput(), '96');
    fill(heightInput(), '80');
    expect(customBlock()).toHaveAttribute('data-selected', 'true');
    expect(customBlock()).toHaveTextContent('Custom (96×80)');
    expect(screen.getByTestId('location-canvas-48x32')).not.toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(submitButton()).toBeEnabled();

    fireEvent.click(submitButton());
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      chapterId: 'ch_AAAAAAAAAA',
      name: 'Gate',
      grid: { unit: 'm', size: 1 },
      background: 'stone-dark',
      visibleToPlayers: false,
      cols: 96,
      rows: 80,
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('невалидный ввод 151/7/пустое: ошибки, submit disabled, затем снова валидно', () => {
    render(dialogElement({ mode: 'create' }));
    fill(nameInput(), 'Gate');

    fill(widthInput(), '151');
    expect(screen.getByTestId('location-canvas-width-error')).toHaveTextContent(
      'Whole numbers from 8 to 150 cells.',
    );
    expect(submitButton()).toBeDisabled();

    fill(heightInput(), '7');
    expect(
      screen.getByTestId('location-canvas-height-error'),
    ).toHaveTextContent('Whole numbers from 8 to 150 cells.');
    expect(submitButton()).toBeDisabled();

    // Очистка поля — не 0: ошибка остаётся, пока не введено целое.
    fill(widthInput(), '');
    expect(screen.getByTestId('location-canvas-width-error')).toHaveTextContent(
      'Whole numbers from 8 to 150 cells.',
    );
    expect(widthInput().value).toBe('');
    expect(submitButton()).toBeDisabled();

    fill(widthInput(), '96');
    fill(heightInput(), '80');
    expect(screen.queryByTestId('location-canvas-width-error')).toBeNull();
    expect(screen.queryByTestId('location-canvas-height-error')).toBeNull();
    expect(submitButton()).toBeEnabled();
  });

  it('редактирование 60×40 → 100×90 → пресет 72×48: payload и синхронизация полей', async () => {
    const onUpdate = vi.fn(async () => undefined);
    render(
      dialogElement({
        mode: 'edit',
        target: location({ cols: 60, rows: 40 }),
        onUpdate,
      }),
    );

    expect(widthInput().value).toBe('60');
    expect(heightInput().value).toBe('40');
    expect(customBlock()).toHaveAttribute('data-selected', 'true');
    expect(customBlock()).toHaveTextContent('Custom (60×40)');
    expect(submitButton()).toBeDisabled();

    fill(widthInput(), '100');
    fill(heightInput(), '90');
    expect(customBlock()).toHaveTextContent('Custom (100×90)');
    expect(submitButton()).toBeEnabled();
    fireEvent.click(submitButton());
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate).toHaveBeenLastCalledWith('loc_AAAAAAAAAA', {
      name: 'Custom hall',
      grid: { unit: 'm', size: 1 },
      background: 'stone-dark',
      visibleToPlayers: false,
      cols: 100,
      rows: 90,
    });

    // Сохранённую локацию открывают заново уже с холстом 100×90; клик по
    // пресету показывает его значения и снимает custom-выбор.
    cleanup();
    render(
      dialogElement({
        mode: 'edit',
        target: location({ cols: 100, rows: 90 }),
        onUpdate,
      }),
    );
    expect(widthInput().value).toBe('100');
    expect(heightInput().value).toBe('90');
    expect(customBlock()).toHaveAttribute('data-selected', 'true');
    fireEvent.click(screen.getByTestId('location-canvas-72x48'));
    expect(widthInput().value).toBe('72');
    expect(heightInput().value).toBe('48');
    expect(screen.getByTestId('location-canvas-72x48')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(customBlock()).toHaveAttribute('data-selected', 'false');
    expect(customBlock()).toHaveTextContent('Custom size');
    expect(submitButton()).toBeEnabled();

    fireEvent.click(submitButton());
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(2));
    expect(onUpdate).toHaveBeenLastCalledWith('loc_AAAAAAAAAA', {
      name: 'Custom hall',
      grid: { unit: 'm', size: 1 },
      background: 'stone-dark',
      visibleToPlayers: false,
      cols: 72,
      rows: 48,
    });
  });

  it('возврат к исходным значениям делает форму чистой и блокирует submit', () => {
    render(
      dialogElement({
        mode: 'edit',
        target: location({ cols: 60, rows: 40 }),
      }),
    );
    fill(widthInput(), '96');
    expect(submitButton()).toBeEnabled();
    // Ввод «1» — ещё не новый холст: кнопка не оживает от недописанного числа.
    fill(widthInput(), '1');
    expect(submitButton()).toBeDisabled();
    fill(widthInput(), '60');
    expect(submitButton()).toBeDisabled();
    // Текст «060» — то же значение 60, форма остаётся чистой.
    fill(widthInput(), '060');
    expect(submitButton()).toBeDisabled();
    expect(customBlock()).toHaveTextContent('Custom (60×40)');
  });
});

describe('LocationDialog: overflow и легаси-холст', () => {
  it('уменьшение под размещённую сцену показывает overflow и блокирует submit', async () => {
    const onUpdate = vi.fn(async () => undefined);
    const target = location({
      id: 'loc_WIDE000000',
      name: 'Wide hall',
      cols: 72,
      rows: 48,
      scenes: [{ sceneId: 'sc_WING000000', x: 60, y: 0 }],
    });
    render(
      dialogElement({
        mode: 'edit',
        target,
        scenes: [
          { id: 'sc_WING000000', name: 'Wing', grid: { cols: 12, rows: 8 } },
        ],
        onUpdate,
      }),
    );
    fill(nameInput(), 'Wide keep');
    fill(widthInput(), '60');
    const overflow = screen.getByTestId('location-canvas-overflow');
    expect(overflow).toHaveTextContent('60×48');
    expect(overflow).toHaveTextContent('Wing');
    expect(submitButton()).toBeDisabled();

    // Невалидное значение не считается overflow: ошибка диапазона важнее.
    fill(widthInput(), '');
    expect(screen.queryByTestId('location-canvas-overflow')).toBeNull();
    expect(screen.getByTestId('location-canvas-width-error')).toBeTruthy();
    expect(submitButton()).toBeDisabled();

    // Возврат к 72×48 снимает блокировку.
    fireEvent.click(screen.getByTestId('location-canvas-72x48'));
    expect(screen.queryByTestId('location-canvas-overflow')).toBeNull();
    expect(submitButton()).toBeEnabled();
    fireEvent.click(submitButton());
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate).toHaveBeenCalledWith('loc_WIDE000000', {
      name: 'Wide keep',
      grid: { unit: 'm', size: 1 },
      background: 'stone-dark',
      visibleToPlayers: false,
      cols: 72,
      rows: 48,
    });
  });

  it('легаси 200×100: подсказка, max 200/150, 201 и 151 запрещены, 180 сохраняется', async () => {
    const onUpdate = vi.fn(async () => undefined);
    render(
      dialogElement({
        mode: 'edit',
        target: location({
          id: 'loc_LEGACY0000',
          name: 'Legacy hall',
          cols: 200,
          rows: 100,
        }),
        onUpdate,
      }),
    );

    expect(widthInput().value).toBe('200');
    expect(heightInput().value).toBe('100');
    expect(widthInput()).toHaveAttribute('max', '200');
    expect(heightInput()).toHaveAttribute('max', '150');
    expect(customBlock()).toHaveTextContent('Custom (200×100)');
    expect(screen.getByTestId('location-canvas-legacy-hint')).toHaveTextContent(
      'A side larger than 150 cells is kept for compatibility: you can shrink it, not grow it.',
    );
    expect(submitButton()).toBeDisabled();

    fill(widthInput(), '201');
    expect(screen.getByTestId('location-canvas-width-error')).toHaveTextContent(
      'Whole numbers from 8 to 200 cells.',
    );
    expect(screen.queryByTestId('location-canvas-legacy-hint')).toBeNull();
    expect(submitButton()).toBeDisabled();

    fill(widthInput(), '180');
    expect(screen.getByTestId('location-canvas-legacy-hint')).toBeTruthy();
    fill(heightInput(), '151');
    expect(
      screen.getByTestId('location-canvas-height-error'),
    ).toHaveTextContent('Whole numbers from 8 to 150 cells.');
    expect(submitButton()).toBeDisabled();

    fill(heightInput(), '100');
    expect(screen.queryByTestId('location-canvas-height-error')).toBeNull();
    expect(submitButton()).toBeEnabled();
    fireEvent.click(submitButton());
    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate).toHaveBeenCalledWith('loc_LEGACY0000', {
      name: 'Legacy hall',
      grid: { unit: 'm', size: 1 },
      background: 'stone-dark',
      visibleToPlayers: false,
      cols: 180,
      rows: 100,
    });
  });

  it('при смене локации поля сбрасываются к её значениям', async () => {
    const first = location({ id: 'loc_FIRST00000', cols: 60, rows: 40 });
    const second = location({
      id: 'loc_SECOND0000',
      name: 'Legacy hall',
      cols: 200,
      rows: 100,
    });
    const { rerender } = render(dialogElement({ mode: 'edit', target: first }));
    fill(widthInput(), '96');
    expect(widthInput().value).toBe('96');

    rerender(dialogElement({ mode: 'edit', target: second }));
    await waitFor(() => expect(widthInput().value).toBe('200'));
    expect(heightInput().value).toBe('100');
    expect(screen.getByTestId('location-canvas-legacy-hint')).toBeTruthy();
    expect(submitButton()).toBeDisabled();
  });
});
