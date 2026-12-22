'use client';

import * as React from 'react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { SHEET_TOUCH_VARS } from './tokens';

/**
 * Микрокнопка листа: 20 px на десктопе и 40 px на телефоне. Размер задан
 * CSS-переменными, чтобы `max-md:`-класс мог переопределить базовую высоту
 * (inline-стиль утилитой не перебить), а шкала оставалась в токенах.
 */
export type MicroButtonProps = Omit<ButtonProps, 'size'>;

export const MicroButton = React.forwardRef<
  HTMLButtonElement,
  MicroButtonProps
>(({ className, style, ...props }, ref) => (
  <Button
    ref={ref}
    size="icon"
    className={cn(
      'h-[var(--sheet-micro)] w-[var(--sheet-micro)] shrink-0 max-md:h-[var(--sheet-touch)] max-md:w-[var(--sheet-touch)]',
      className,
    )}
    style={{ ...SHEET_TOUCH_VARS, ...style }}
    {...props}
  />
));
MicroButton.displayName = 'MicroButton';
