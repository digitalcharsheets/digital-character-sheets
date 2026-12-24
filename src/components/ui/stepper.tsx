import * as React from 'react';

import { Minus, Plus } from 'lucide-react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: STEPPER ─────────────────────────────────────────────────────
 * Единый стандарт шага «−/+» для счётчиков листов и ядра.
 *
 * Видимый квадрат — 24 px с иконкой 16 px на любой ширине (как на десктопе у
 * D&D 5e); на телефоне его оборачивает прозрачная зона нажатия 40×40
 * (`icon-xs-touch`), поэтому тач-цель остаётся нормативной, а визуал не
 * раздувается. Это тот же приём, что у `TinyIcon` (16 → 32) и `SheetCheckbox`
 * (16 → 40): наружу растёт только зона нажатия, а не рамка.
 *
 * `Stepper` собирает пару кнопок и значение; `StepButton` нужен там, где
 * между кнопками стоит не число, а шкала (спасброски, пипсы ячеек заклинаний).
 * Цвета и состояния — токены кита; собственных hex/палитры нет.
 */
export interface StepButtonProps extends Omit<
  ButtonProps,
  'size' | 'variant' | 'children'
> {
  /** Направление шага: выбирает иконку и порядок в вертикальном `Stepper`. */
  direction: 'decrease' | 'increase';
  /** Доступное имя кнопки; обязательно, как у любой иконочной кнопки. */
  label: string;
}

export const StepButton = React.forwardRef<HTMLButtonElement, StepButtonProps>(
  ({ direction, label, className, ...props }, ref) => (
    <Button
      ref={ref}
      type="button"
      size="icon-xs-touch"
      variant="ghost"
      aria-label={label}
      className={cn(
        'group relative shrink-0 rounded-md p-0 hover:bg-transparent',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        data-stepper-visual=""
        className={cn(
          'bg-background border-input group-hover:bg-accent group-focus-visible:bg-accent pointer-events-none absolute top-1/2 left-1/2 grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-md border transition-colors',
        )}
      >
        {direction === 'decrease' ? (
          <Minus className="h-4 w-4" />
        ) : (
          <Plus className="h-4 w-4" />
        )}
      </span>
    </Button>
  ),
);
StepButton.displayName = 'StepButton';

export interface StepperProps {
  /** Текущее значение или готовая подпись (например, `2 / 5`). */
  value: React.ReactNode;
  onDecrease: () => void;
  onIncrease: () => void;
  decreaseLabel: string;
  increaseLabel: string;
  decreaseDisabled?: boolean;
  increaseDisabled?: boolean;
  /**
   * Только значение, без кнопок: гостевой/табличный read-only лист DH1 не
   * показывает шаги. Для DH2 read-only кнопки остаются (disabled), чтобы
   * общий страж read-only помечал их `data-readonly-disabled`.
   */
  readOnly?: boolean;
  /** База `data-testid`: кнопки получают `${testId}-decrease`/`-increase`. */
  testId?: string;
  /**
   * `horizontal` — «− значение +»; `vertical` — «+ значение −» (узкая ячейка
   * Влияния в компактной полосе DH).
   */
  orientation?: 'horizontal' | 'vertical';
  /** Доступное имя группы; по умолчанию группа без имени. */
  groupLabel?: string;
  /** Доп. классы значения (ширина, кегль, цвет severity). */
  valueClassName?: string;
  className?: string;
}

export function Stepper({
  value,
  onDecrease,
  onIncrease,
  decreaseLabel,
  increaseLabel,
  decreaseDisabled = false,
  increaseDisabled = false,
  readOnly = false,
  testId,
  orientation = 'horizontal',
  groupLabel,
  valueClassName,
  className,
}: StepperProps) {
  const decrease = (
    <StepButton
      direction="decrease"
      label={decreaseLabel}
      disabled={decreaseDisabled}
      onClick={onDecrease}
      data-testid={testId ? `${testId}-decrease` : undefined}
    />
  );
  const increase = (
    <StepButton
      direction="increase"
      label={increaseLabel}
      disabled={increaseDisabled}
      onClick={onIncrease}
      data-testid={testId ? `${testId}-increase` : undefined}
    />
  );
  const valueNode = (
    <span
      data-stepper-value=""
      data-testid={testId ? `${testId}-value` : undefined}
      className={cn(
        'min-w-[1.2rem] text-center text-sm leading-tight font-bold',
        valueClassName,
      )}
    >
      {value}
    </span>
  );

  if (readOnly) return valueNode;

  return (
    <div
      role={groupLabel ? 'group' : undefined}
      aria-label={groupLabel}
      data-stepper={orientation}
      className={cn(
        'inline-flex items-center justify-center gap-0.5',
        orientation === 'vertical' && 'flex-col',
        className,
      )}
    >
      {orientation === 'vertical' ? (
        <>
          {increase}
          {valueNode}
          {decrease}
        </>
      ) : (
        <>
          {decrease}
          {valueNode}
          {increase}
        </>
      )}
    </div>
  );
}
