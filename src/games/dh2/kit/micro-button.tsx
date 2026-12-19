'use client';

import * as React from 'react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { SHEET_HEIGHTS } from './tokens';

/**
 * Микрокнопка листа (20 px): иконочная кнопка кита с высотой из шкалы.
 * Вариант и состояния остаются у ядрового `Button`; шкала листа задаёт
 * только размер, которого в ядре нет.
 */
export type MicroButtonProps = Omit<ButtonProps, 'size'>;

export const MicroButton = React.forwardRef<
  HTMLButtonElement,
  MicroButtonProps
>(({ className, style, ...props }, ref) => (
  <Button
    ref={ref}
    size="icon"
    className={cn('shrink-0', className)}
    style={{
      height: SHEET_HEIGHTS.micro,
      width: SHEET_HEIGHTS.micro,
      ...style,
    }}
    {...props}
  />
));
MicroButton.displayName = 'MicroButton';
