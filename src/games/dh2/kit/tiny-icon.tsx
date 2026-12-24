'use client';

import * as React from 'react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { SHEET_HEIGHTS } from './tokens';

/**
 * Самая мелкая иконочная кнопка листа (16 px): заметки у метрик и сброс
 * ручных поправок. Композиция ядрового `Button`, высота — из шкалы.
 *
 * На телефоне видимый квадрат остаётся 16 px, но зона нажатия расширяется
 * псевдоэлементом до 32×32: в пятиколоночной сетке характеристик 40 px
 * перекрыли бы соседние ячейки, а 16 px — ниже плотного минимума. В ячейке
 * Влияния DH2 расширение отключают (`touch={false}`): там зона нажатия
 * стопки «+/−» 40 px начинается сразу под заголовком и зона заметки
 * перекрыла бы «+».
 */
export type TinyIconProps = Omit<ButtonProps, 'size'> & {
  /** Расширять ли зону нажатия на `<md` до 32×32 псевдоэлементом. */
  touch?: boolean;
};

const TINY_TOUCH_CLASS = `relative max-md:before:absolute max-md:before:top-0 max-md:before:right-0 max-md:before:h-8 max-md:before:w-8 max-md:before:content-['']`;

export const TinyIcon = React.forwardRef<HTMLButtonElement, TinyIconProps>(
  ({ className, style, touch = true, ...props }, ref) => (
    <Button
      ref={ref}
      size="icon"
      className={cn('shrink-0', touch && TINY_TOUCH_CLASS, className)}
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
