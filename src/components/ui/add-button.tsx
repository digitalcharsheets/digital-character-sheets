'use client';

import * as React from 'react';

import { Button, type ButtonProps } from '@/components/ui/button';

/**
 * ─── LANDMARK: ADD BUTTON ──────────────────────────────────────────────────
 * Единый стандарт кнопок «Добавить» на листах всех игр.
 *
 * В просмотре (`editing={false}`) кнопка светлая и не спорит с содержимым —
 * `outline`; в правке (`editing={true}`) — явно выделена акцентом игры
 * (`default`/`primary`). Тон задаёт только режим, а не место на листе: иначе
 * один и тот же «Add» в соседних секциях выглядит то залитым акцентом, то
 * outline, и взгляд не понимает, где правка, а где просто просмотр.
 *
 * `data-add-state="view|edit"` — крючок для тестов и визуальных проверок.
 * Состав кнопки (иконка `Plus`, подпись, размер) остаётся за вызывающим
 * кодом: «Add» в строке, иконочная «+» и «Add experience» используют одну
 * тональность, но разную плотность.
 */
export interface AddButtonProps extends Omit<ButtonProps, 'variant'> {
  /** Режим листа: false — светлая кнопка просмотра, true — акцент правки. */
  editing?: boolean;
}

export const AddButton = React.forwardRef<HTMLButtonElement, AddButtonProps>(
  ({ editing = false, className, ...props }, ref) => (
    <Button
      ref={ref}
      type="button"
      variant={editing ? 'default' : 'outline'}
      data-add-button=""
      data-add-state={editing ? 'edit' : 'view'}
      className={className}
      {...props}
    />
  ),
);
AddButton.displayName = 'AddButton';
