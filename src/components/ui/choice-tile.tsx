'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

export type ChoiceTileProps = {
  title: string;
  description?: string;
  /** Третья строка: редакции, метаданные, счётчик. */
  meta?: string;
  selected?: boolean;
  disabled?: boolean;
  testId?: string;
  onClick?: () => void;
  className?: string;
  children?: ReactNode;
};

/**
 * Плитка выбора: игра, редакция, режим. Нажимается целиком, поэтому это
 * кнопка, а не карточка со ссылкой внутри — иначе фокус и Enter ведут себя
 * по-разному у мыши и клавиатуры.
 *
 * Размеры и цвета — токены кита; `selected` — единственное состояние, которое
 * плитка добавляет к hover и focus.
 */
export function ChoiceTile({
  title,
  description,
  meta,
  selected = false,
  disabled = false,
  testId,
  onClick,
  className,
  children,
}: ChoiceTileProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      aria-pressed={selected || undefined}
      className={cn(
        'hover:border-primary hover:bg-accent/40 focus-visible:ring-ring rounded-lg border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
        selected && 'border-primary bg-accent/40',
        className,
      )}
    >
      <span className="block font-semibold">{title}</span>
      {description && (
        <span className="text-muted-foreground mt-1 block text-sm">
          {description}
        </span>
      )}
      {meta && (
        <span className="text-muted-foreground mt-3 block text-xs">{meta}</span>
      )}
      {children}
    </button>
  );
}
