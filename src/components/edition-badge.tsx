// src/components/edition-badge.tsx
'use client';

import type { CardBadgeVariant } from '@/games/types';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: EDITION BADGE ──────────────────────────────────────────────
 * Бейдж «игра / редакция»: две строки, игра — жирным. Один компонент на
 * карточку персонажа и карточку стола: пользователь не должен видеть две
 * разные рамки/оттенки для одной и той же пары названий.
 */
export function EditionBadge({
  game,
  edition,
  fallback,
  accent,
  variant,
  className,
}: {
  game?: string;
  edition?: string;
  fallback: string;
  accent?: boolean;
  variant: CardBadgeVariant;
  className?: string;
}) {
  return (
    <div
      data-testid="edition-badge"
      className={cn(
        'inline-flex max-w-full flex-col items-start rounded-lg border px-2.5 py-1 leading-tight',
        !accent &&
          (variant === 'secondary'
            ? 'bg-secondary text-secondary-foreground border-transparent'
            : 'border-border text-foreground'),
        className,
      )}
      // `hsl(var(--card-accent) …)` не генерируется Tailwind как utility (var
      // в произвольном значении), поэтому акцент задаём инлайном: переменная
      // наследуется от карточки с `data-card-accent`.
      style={
        accent
          ? {
              color: 'var(--card-accent-strong, hsl(var(--card-accent)))',
              backgroundColor: 'hsl(var(--card-accent) / 0.10)',
              borderColor: 'hsl(var(--card-accent) / 0.40)',
            }
          : undefined
      }
    >
      <span className="text-11px font-semibold sm:text-xs">
        {game ?? fallback}
      </span>
      {edition && (
        <span className="text-10px sm:text-11px font-normal">{edition}</span>
      )}
    </div>
  );
}
