// @vitest-environment jsdom
import { createElement, useState } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { LocationCanvasField } from '@/components/parties/location-canvas-field';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';
import type { PartyLocationCanvas } from '@/lib/parties';

import { withChildren } from '@tests/support/sdk-dom';

/**
 * Поле холста локации: пресеты 48×32 / 72×48, свой размер 8…150, ошибки
 * диапазона, переход в custom по фокусу/вводу и легаси-сторона >150.
 * Текст полей держит родитель, поэтому «1» и пустое поле не превращаются в
 * 0/NaN и очистка работает.
 */

afterEach(cleanup);

function FieldHarness({
  initial = null,
  colsText,
  rowsText,
}: {
  initial?: PartyLocationCanvas | null;
  colsText?: string;
  rowsText?: string;
}) {
  const [draft, setDraft] = useState({
    colsText: colsText ?? String(initial?.cols ?? 48),
    rowsText: rowsText ?? String(initial?.rows ?? 32),
  });
  return createElement(LocationCanvasField, {
    draft,
    initial,
    onChange: setDraft,
  });
}

function renderField(
  options: {
    initial?: PartyLocationCanvas | null;
    colsText?: string;
    rowsText?: string;
  } = {},
) {
  return render(
    createElement(
      LanguageProvider,
      withChildren(
        {
          initialLanguage: 'en' as const,
          initialMessages: enTranslations,
        },
        createElement(FieldHarness, options),
      ),
    ),
  );
}

const customBlock = () => screen.getByTestId('location-canvas-custom');
const widthInput = () =>
  screen.getByTestId('location-canvas-width') as HTMLInputElement;
const heightInput = () =>
  screen.getByTestId('location-canvas-height') as HTMLInputElement;

describe('LocationCanvasField: пресеты и свой размер', () => {
  it('по умолчанию 48×32: пресет выбран, поля показывают значения пресета', () => {
    renderField();
    expect(screen.getByTestId('location-canvas-48x32')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('location-canvas-72x48')).not.toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(widthInput().value).toBe('48');
    expect(heightInput().value).toBe('32');
    expect(widthInput()).toHaveAttribute('max', '150');
    expect(heightInput()).toHaveAttribute('max', '150');
    expect(widthInput()).toHaveAttribute('min', '8');
    expect(widthInput()).toHaveAttribute('step', '1');
    expect(customBlock()).toHaveAttribute('data-selected', 'false');
    expect(customBlock()).toHaveTextContent('Custom size');
    expect(customBlock()).toHaveTextContent(
      'Width and height: 8 to 150 cells; the GM picks the size. Scenes must fit inside.',
    );
    expect(screen.queryByTestId('location-canvas-width-error')).toBeNull();
    expect(screen.queryByTestId('location-canvas-height-error')).toBeNull();
    expect(screen.queryByTestId('location-canvas-legacy-hint')).toBeNull();
  });

  it('ввод 96×80 переводит в custom, пресеты снимаются; клик пресета возвращает значения', () => {
    renderField();
    fireEvent.change(widthInput(), { target: { value: '96' } });
    fireEvent.change(heightInput(), { target: { value: '80' } });
    expect(customBlock()).toHaveAttribute('data-selected', 'true');
    expect(customBlock()).toHaveTextContent('Custom (96×80)');
    expect(customBlock()).toHaveTextContent(
      'Custom canvas: change the width and height below.',
    );
    expect(screen.getByTestId('location-canvas-48x32')).not.toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('location-canvas-72x48')).not.toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(screen.getByTestId('location-canvas-72x48'));
    expect(widthInput().value).toBe('72');
    expect(heightInput().value).toBe('48');
    expect(screen.getByTestId('location-canvas-72x48')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(customBlock()).toHaveAttribute('data-selected', 'false');
    expect(customBlock()).toHaveTextContent('Custom size');
  });

  it('фокус в поле при значениях пресета переводит выбор в custom, blur возвращает', () => {
    renderField();
    fireEvent.focus(widthInput());
    expect(customBlock()).toHaveAttribute('data-selected', 'true');
    fireEvent.blur(widthInput());
    expect(customBlock()).toHaveAttribute('data-selected', 'false');
    // Ввод в поле при пресете тоже переводит в custom.
    fireEvent.change(widthInput(), { target: { value: '60' } });
    expect(customBlock()).toHaveAttribute('data-selected', 'true');
    expect(customBlock()).toHaveTextContent('Custom (60×32)');
  });

  it('ручной ввод значений пресета снова включает пресет', () => {
    renderField();
    fireEvent.change(widthInput(), { target: { value: '72' } });
    fireEvent.change(heightInput(), { target: { value: '48' } });
    expect(screen.getByTestId('location-canvas-72x48')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(customBlock()).toHaveAttribute('data-selected', 'false');
  });
});

describe('LocationCanvasField: ошибки диапазона', () => {
  it('пустое поле и 7/151 — ошибка и aria-invalid; 150 — валидно', () => {
    renderField();
    fireEvent.change(widthInput(), { target: { value: '' } });
    expect(screen.getByTestId('location-canvas-width-error')).toHaveTextContent(
      'Whole numbers from 8 to 150 cells.',
    );
    expect(widthInput()).toHaveAttribute('aria-invalid', 'true');
    expect(customBlock()).toHaveAttribute('data-selected', 'true');
    // Пока ширина невалидна, высота остаётся валидной.
    expect(screen.queryByTestId('location-canvas-height-error')).toBeNull();

    fireEvent.change(widthInput(), { target: { value: '7' } });
    expect(screen.getByTestId('location-canvas-width-error')).toHaveTextContent(
      'Whole numbers from 8 to 150 cells.',
    );

    fireEvent.change(widthInput(), { target: { value: '151' } });
    expect(screen.getByTestId('location-canvas-width-error')).toHaveTextContent(
      'Whole numbers from 8 to 150 cells.',
    );
    expect(customBlock()).toHaveTextContent('Custom size');

    fireEvent.change(widthInput(), { target: { value: '150' } });
    expect(screen.queryByTestId('location-canvas-width-error')).toBeNull();
    expect(widthInput()).not.toHaveAttribute('aria-invalid');

    fireEvent.change(heightInput(), { target: { value: '151' } });
    expect(
      screen.getByTestId('location-canvas-height-error'),
    ).toHaveTextContent('Whole numbers from 8 to 150 cells.');
    expect(heightInput()).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(heightInput(), { target: { value: '8' } });
    expect(screen.queryByTestId('location-canvas-height-error')).toBeNull();
  });

  it('оба поля пустые — обе ошибки независимы', () => {
    renderField();
    fireEvent.change(widthInput(), { target: { value: '' } });
    fireEvent.change(heightInput(), { target: { value: '' } });
    expect(screen.getByTestId('location-canvas-width-error')).toBeTruthy();
    expect(screen.getByTestId('location-canvas-height-error')).toBeTruthy();
    expect(
      screen
        .getByTestId('location-canvas-width')
        .getAttribute('aria-describedby'),
    ).toBe('location-canvas-width-error');
    expect(
      screen
        .getByTestId('location-canvas-height')
        .getAttribute('aria-describedby'),
    ).toBe('location-canvas-height-error');
  });
});

describe('LocationCanvasField: легаси-сторона больше 150', () => {
  it('200×100 сохраняется, max полей 200/150, подсказка о совместимости', () => {
    renderField({ initial: { cols: 200, rows: 100 } });
    expect(widthInput().value).toBe('200');
    expect(heightInput().value).toBe('100');
    expect(widthInput()).toHaveAttribute('max', '200');
    expect(heightInput()).toHaveAttribute('max', '150');
    expect(customBlock()).toHaveTextContent('Custom (200×100)');
    expect(customBlock()).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('location-canvas-legacy-hint')).toHaveTextContent(
      'A side larger than 150 cells is kept for compatibility: you can shrink it, not grow it.',
    );
  });

  it('увеличение выше initial запрещено, уменьшение до ≤150 убирает подсказку', () => {
    renderField({ initial: { cols: 200, rows: 100 } });
    fireEvent.change(widthInput(), { target: { value: '201' } });
    expect(screen.getByTestId('location-canvas-width-error')).toHaveTextContent(
      'Whole numbers from 8 to 200 cells.',
    );
    expect(screen.queryByTestId('location-canvas-legacy-hint')).toBeNull();

    // 180 — всё ещё легаси-сторона (>150) и ≤ initial: валидно, подсказка снова.
    fireEvent.change(widthInput(), { target: { value: '180' } });
    expect(screen.queryByTestId('location-canvas-width-error')).toBeNull();
    expect(screen.getByTestId('location-canvas-legacy-hint')).toBeTruthy();

    // 150 — уже обычная сторона: подсказка о совместимости не нужна.
    fireEvent.change(widthInput(), { target: { value: '150' } });
    expect(screen.queryByTestId('location-canvas-width-error')).toBeNull();
    expect(screen.queryByTestId('location-canvas-legacy-hint')).toBeNull();

    // Высота выше 150 и выше исходной 100 — ошибка с пределом 150.
    fireEvent.change(heightInput(), { target: { value: '151' } });
    expect(
      screen.getByTestId('location-canvas-height-error'),
    ).toHaveTextContent('Whole numbers from 8 to 150 cells.');
  });

  it('120×120 допустим для 200×100: высота выросла, но осталась ≤150', () => {
    renderField({ initial: { cols: 200, rows: 100 } });
    fireEvent.change(widthInput(), { target: { value: '120' } });
    fireEvent.change(heightInput(), { target: { value: '120' } });
    expect(screen.queryByTestId('location-canvas-width-error')).toBeNull();
    expect(screen.queryByTestId('location-canvas-height-error')).toBeNull();
    expect(customBlock()).toHaveTextContent('Custom (120×120)');
    // Ни одна сторона больше 150 не сохраняется — подсказки нет.
    expect(screen.queryByTestId('location-canvas-legacy-hint')).toBeNull();
  });
});
