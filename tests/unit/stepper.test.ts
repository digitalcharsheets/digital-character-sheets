// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StepButton, Stepper } from '@/components/ui/stepper';

/**
 * ─── LANDMARK: STEPPER TESTS ──────────────────────────────────────────────
 * Стандарт счётчика «− значение +»: доступные имена, testid-пара, вызов
 * шагов, disabled и вертикальный порядок Влияния. Размеры (24 px визуал,
 * 40 px зона нажатия) проверяет живой браузер: unit-тест в jsdom геометрию
 * не считает.
 */

afterEach(() => {
  cleanup();
});

function renderStepper(
  overrides: Partial<React.ComponentProps<typeof Stepper>> = {},
) {
  const onDecrease = vi.fn();
  const onIncrease = vi.fn();
  render(
    createElement(Stepper, {
      value: 12,
      onDecrease,
      onIncrease,
      decreaseLabel: 'Wounds: Decrease',
      increaseLabel: 'Wounds: Increase',
      testId: 'wounds-points',
      groupLabel: 'Wounds',
      ...overrides,
    }),
  );
  return { onDecrease, onIncrease };
}

describe('Stepper', () => {
  it('рисует пару кнопок с именами, testid и значением', () => {
    renderStepper();

    expect(screen.getByRole('group', { name: 'Wounds' })).toBeInTheDocument();
    const decrease = screen.getByRole('button', {
      name: 'Wounds: Decrease',
    });
    const increase = screen.getByRole('button', {
      name: 'Wounds: Increase',
    });
    expect(decrease).toHaveAttribute('type', 'button');
    expect(decrease).toHaveAttribute('data-testid', 'wounds-points-decrease');
    expect(increase).toHaveAttribute('data-testid', 'wounds-points-increase');
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByTestId('wounds-points-value')).toHaveTextContent('12');
    expect(decrease.querySelector('[data-stepper-visual]')).not.toBeNull();
    expect(increase.querySelector('svg')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  });

  it('вызывает шаги по клику и не вызывает у disabled-кнопки', () => {
    const { onDecrease, onIncrease } = renderStepper({
      decreaseDisabled: true,
    });

    const decrease = screen.getByRole('button', {
      name: 'Wounds: Decrease',
    }) as HTMLButtonElement;
    const increase = screen.getByRole('button', {
      name: 'Wounds: Increase',
    }) as HTMLButtonElement;
    expect(decrease).toBeDisabled();

    fireEvent.click(decrease);
    expect(onDecrease).not.toHaveBeenCalled();
    fireEvent.click(increase);
    expect(onIncrease).toHaveBeenCalledTimes(1);
  });

  it('в вертикальном режиме ставит «+» сверху, значение в середине, «−» снизу', () => {
    renderStepper({ orientation: 'vertical', value: '35' });

    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Wounds: Increase',
      'Wounds: Decrease',
    ]);
    const container = screen.getByRole('group', { name: 'Wounds' });
    expect(container).toHaveAttribute('data-stepper', 'vertical');
    expect(container.textContent).toContain('35');
  });

  it('readOnly показывает только значение, без кнопок', () => {
    renderStepper({ readOnly: true });

    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('wounds-points-value')).toHaveTextContent('12');
  });

  it('StepButton — самостоятельная кнопка с зоной 40 на телефоне', () => {
    const onClick = vi.fn();
    render(
      createElement(StepButton, {
        direction: 'increase',
        label: 'Successes +',
        onClick,
        'data-testid': 'death-saves-increase',
      } as React.ComponentProps<typeof StepButton>),
    );

    const button = screen.getByRole('button', { name: 'Successes +' });
    expect(button).toHaveAttribute('data-testid', 'death-saves-increase');
    expect(button.querySelector('[data-stepper-visual]')).not.toBeNull();
    // Видимый квадрат 24 px; на телефоне зона нажатия растёт до 40 px.
    expect(button.className).toContain('h-6');
    expect(button.className).toContain('w-6');
    expect(button.className).toContain('max-md:h-10');
    expect(button.className).toContain('max-md:w-10');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
