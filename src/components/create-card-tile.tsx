// src/components/create-card-tile.tsx
'use client';

import Link from 'next/link';

import { PlusCircle } from 'lucide-react';

import { cn } from '@/lib/utils';

const TILE_CLASS =
  'text-muted-foreground hover:border-primary hover:text-foreground focus-visible:ring-ring flex min-h-[64px] w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-3 text-center transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 sm:min-h-[200px] sm:gap-1.5 sm:p-4';

/**
 * ─── LANDMARK: CREATE CARD TILE ───────────────────────────────────────────
 * Пунктирная плитка «создать» на дашборде: стол и персонаж обязаны выглядеть
 * и вести себя одинаково (рамка, hover, иконка, высота). Разные размеры и
 * цвета hover в двух соседних секциях читались как разные по смыслу действия.
 *
 * `href` — переход на отдельную страницу создания; `onClick` — плитка в
 * той же сетке, где форма открывается диалогом (сцены стола). Два способа
 * не смешиваются: плитка либо ссылка, либо кнопка.
 */
export function CreateCardTile({
  href,
  label,
  description,
  testId,
  onClick,
  disabled,
  title,
}: {
  href?: string;
  label: string;
  description?: string;
  testId: string;
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
}) {
  const content = (
    <>
      <PlusCircle aria-hidden className="h-5 w-5 sm:h-8 sm:w-8" />
      <span className="text-sm font-semibold sm:text-base">{label}</span>
      {description && (
        <span className="hidden text-xs sm:inline">{description}</span>
      )}
    </>
  );

  if (href) {
    return (
      <Link href={href} data-testid={testId} className={TILE_CLASS}>
        {content}
      </Link>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      data-testid={testId}
      className={cn(TILE_CLASS, 'cursor-pointer')}
    >
      {content}
    </button>
  );
}
