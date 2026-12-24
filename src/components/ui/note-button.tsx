'use client';

import * as React from 'react';

import { Info } from 'lucide-react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: NOTE BUTTON ─────────────────────────────────────────────────
 * Единый стандарт иконки заметки («i») для листов всех игр.
 *
 * Фона у кнопки нет ни в каком состоянии: это просто знак «i». Пустая
 * заметка — `muted-foreground`, записанная — акцент игры (`primary`); меняется
 * только цвет иконки. `secondary`-подложка смешивала заметку с фоном и
 * делала иконку похожей на отдельную плашку; `hover`/`focus` серый квадрат
 * тоже не рисуют — остаётся смена цвета и штатное focus-ring кнопки.
 *
 * Размеры — две плотности:
 * - `row` (по умолчанию): 24×24 видимых, иконка 16 px, на телефоне зона
 *   нажатия 40×40 (`icon-xs-touch`), как у `Stepper`;
 * - `compact`: 16×16 видимых, иконка 16 px, на телефоне зона 32×32
 *   псевдоэлементом (`TinyIcon`-приём) — для ячеек характеристик и компактной
 *   полосы, где 40 px перекрыли бы соседние элементы. `touch={false}` отключает
 *   расширение там, где под иконкой сразу начинается зона «+/−» (Влияние DH2).
 *
 * `data-note-state="empty|filled"` — стабильный крючок для тестов и для
 * визуальных проверок; `aria-label` обязателен, как у любой иконочной кнопки.
 */
export type NoteButtonSize = 'row' | 'compact';

export interface NoteButtonProps extends Omit<
  ButtonProps,
  'variant' | 'size' | 'children'
> {
  /** Есть ли сохранённая заметка: меняет только цвет иконки. */
  hasNote?: boolean;
  /** Доступное имя кнопки (например, «Notes for Wisdom»). */
  label: string;
  /** Плотность: строка/список (`row`) или ячейка/компакт (`compact`). */
  size?: NoteButtonSize;
  /** Для `compact`: расширять ли зону нажатия до 32×32 на телефоне. */
  touch?: boolean;
}

const COMPACT_TOUCH_CLASS = `relative max-md:before:absolute max-md:before:top-0 max-md:before:right-0 max-md:before:h-8 max-md:before:w-8 max-md:before:content-['']`;

export const NoteButton = React.forwardRef<HTMLButtonElement, NoteButtonProps>(
  (
    { hasNote = false, label, size = 'row', touch = true, className, ...props },
    ref,
  ) => (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size={size === 'row' ? 'icon-xs-touch' : 'icon'}
      aria-label={label}
      data-note-button=""
      data-note-state={hasNote ? 'filled' : 'empty'}
      className={cn(
        'shrink-0 p-0 hover:bg-transparent',
        size === 'compact' && 'h-4 w-4',
        size === 'compact' && touch && COMPACT_TOUCH_CLASS,
        hasNote
          ? 'text-primary hover:text-primary'
          : 'text-muted-foreground hover:text-foreground',
        className,
      )}
      {...props}
    >
      <Info className="h-4 w-4" aria-hidden="true" />
    </Button>
  ),
);
NoteButton.displayName = 'NoteButton';
