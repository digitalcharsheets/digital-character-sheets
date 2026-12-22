'use client';

import * as React from 'react';

import { Checkbox, type CheckboxProps } from '@/components/ui/checkbox';

import { SHEET_TOUCH_VARS } from './tokens';

/**
 * Чекбокс листа: визуально тот же квадрат 16 px, но на телефоне его оборачивает
 * `label` с зоной нажатия 40×40. Клик по обёртке браузер пересылает вложенному
 * Radix Checkbox, поэтому `onCheckedChange`, клавиатура и `aria-label` работают
 * как раньше, а визуальный размер и цвета остаются прежними.
 */
export type SheetCheckboxProps = CheckboxProps;

export const SheetCheckbox = React.forwardRef<
  React.ElementRef<typeof Checkbox>,
  SheetCheckboxProps
>(({ className, id, ...props }, ref) => {
  // Явный `htmlFor` нужен и линтеру, и скринридеру: обёртка-label иначе
  // осталась бы без связи с контролом. Свой `id` вызывающего сохраняем —
  // на него уже могут ссылаться внешние подписи.
  const generatedId = React.useId();
  const controlId = id ?? generatedId;
  return (
    <label
      htmlFor={controlId}
      style={SHEET_TOUCH_VARS}
      className="inline-flex h-[var(--sheet-tiny)] w-[var(--sheet-tiny)] shrink-0 cursor-pointer items-center justify-center max-md:h-[var(--sheet-touch)] max-md:w-[var(--sheet-touch)]"
    >
      <Checkbox ref={ref} id={controlId} className={className} {...props} />
    </label>
  );
});
SheetCheckbox.displayName = 'SheetCheckbox';
