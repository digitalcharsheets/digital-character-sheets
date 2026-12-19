'use client';

import * as React from 'react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { SHEET_HEIGHTS } from './tokens';

/**
 * Самая мелкая иконочная кнопка листа (16 px): заметки у метрик и сброс
 * ручных поправок. Композиция ядрового `Button`, высота — из шкалы.
 */
export type TinyIconProps = Omit<ButtonProps, 'size'>;

export const TinyIcon = React.forwardRef<HTMLButtonElement, TinyIconProps>(
  ({ className, style, ...props }, ref) => (
    <Button
      ref={ref}
      size="icon"
      className={cn('shrink-0', className)}
      style={{
        height: SHEET_HEIGHTS.tiny,
        width: SHEET_HEIGHTS.tiny,
        ...style,
      }}
      {...props}
    />
  ),
);
TinyIcon.displayName = 'TinyIcon';
