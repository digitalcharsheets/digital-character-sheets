// src/components/create-card-tile.tsx
'use client';

import Link from 'next/link';

import { PlusCircle } from 'lucide-react';

/**
 * ─── LANDMARK: CREATE CARD TILE ───────────────────────────────────────────
 * Пунктирная плитка «создать» на дашборде: стол и персонаж обязаны выглядеть
 * и вести себя одинаково (рамка, hover, иконка, высота). Разные размеры и
 * цвета hover в двух соседних секциях читались как разные по смыслу действия.
 */
export function CreateCardTile({
  href,
  label,
  description,
  testId,
}: {
  href: string;
  label: string;
  description?: string;
  testId: string;
}) {
  return (
    <Link
      href={href}
      data-testid={testId}
      className="text-muted-foreground hover:border-primary hover:text-foreground focus-visible:ring-ring flex min-h-[64px] w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-3 text-center transition-colors focus-visible:ring-2 focus-visible:outline-none sm:min-h-[200px] sm:gap-1.5 sm:p-4"
    >
      <PlusCircle aria-hidden className="h-5 w-5 sm:h-8 sm:w-8" />
      <span className="text-sm font-semibold sm:text-base">{label}</span>
      {description && (
        <span className="hidden text-xs sm:inline">{description}</span>
      )}
    </Link>
  );
}
