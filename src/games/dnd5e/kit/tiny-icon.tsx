'use client';

import * as React from 'react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { SHEET_TOUCH_VARS } from './tokens';

/**
 * Самая мелкая иконочная кнопка листа (16 px): заметки у метрик и сброс
 * ручных поправок. Композиция ядрового `Button`; на телефоне зона нажатия
 * 40 px (`--sheet-touch`), а иконка не увеличивается.
 */
export type TinyIconProps = Omit<ButtonProps, 'size'>;

export const TinyIcon = React.forwardRef<HTMLButtonElement, TinyIconProps>(
  ({ className, style, ...props }, ref) => (
    <Button
      ref={ref}
      size="icon"
      className={cn(
        'h-[var(--sheet-tiny)] w-[var(--sheet-tiny)] shrink-0 max-md:h-[var(--sheet-touch)] max-md:w-[var(--sheet-touch)]',
        className,
      )}
      style={{ ...SHEET_TOUCH_VARS, ...style }}
      {...props}
    />
  ),
);
TinyIcon.displayName = 'TinyIcon';
