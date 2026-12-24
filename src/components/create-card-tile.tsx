// src/components/create-card-tile.tsx
'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';

import { PlusCircle } from 'lucide-react';

import { cn } from '@/lib/utils';

const TILE_CLASS =
  'text-muted-foreground hover:border-primary hover:text-foreground focus-visible:ring-ring flex h-full min-h-[64px] w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-3 text-center transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 md:min-h-[200px] md:gap-1.5 md:p-4';

/**
 * ─── LANDMARK: CREATE CARD TILE ───────────────────────────────────────────
 * Пунктирная плитка действия на дашборде: создать стол/персонажа или
 * присоединиться по коду. Все такие ячейки обязаны выглядеть и вести себя
 * одинаково (рамка, hover, иконка, высота), иначе соседние действия читаются
 * как разные по смыслу. `icon` заменяет плюс на иконку конкретного действия.
 *
 * До `md` плитка компактная (иконка 20 px, без описания): на телефоне это
 * действие рядом с карточками, и высокая плитка ломала бы ритм списка.
 * С `md` (768 px) она снова высокая, с иконкой 32 px и описанием.
 *
 * `href` — переход на отдельную страницу создания; `onClick` — плитка в
 * той же сетке, где форма открывается диалогом (сцены стола, вход по коду).
 * Два способа не смешиваются: плитка либо ссылка, либо кнопка.
 */
export function CreateCardTile({
  href,
  label,
  description,
  testId,
  onClick,
  disabled,
  title,
  icon,
}: {
  href?: string;
  label: string;
  description?: string;
  testId: string;
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
  /** Иконка действия; по умолчанию плюс «создать». */
  icon?: ReactNode;
}) {
  const content = (
    <>
      {icon ?? <PlusCircle aria-hidden className="h-5 w-5 md:h-8 md:w-8" />}
      <span className="text-sm font-semibold md:text-base">{label}</span>
      {description && (
        <span className="hidden text-xs md:inline">{description}</span>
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
