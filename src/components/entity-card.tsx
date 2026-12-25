'use client';

import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/utils';

interface EntityCardProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'title'
> {
  /** Поверхность карточки: `raised` — рабочий список, `muted` — архив/корзина. */
  surface?: 'raised' | 'muted';
  /** Система для акцента редакции; `null` — нейтральная карточка. */
  accent?: string | null;
  /** Ручка перетаскивания слева; разметку слоя карточка не повторяет. */
  dragHandle?: ReactNode;
  /** Ссылка-оверлей на всю карточку (стол на дашборде и в списках). */
  overlay?: ReactNode;
  badges?: ReactNode;
  badgesClassName?: string;
  title: ReactNode;
  titleClassName?: string;
  /** Плашка/строка сразу под названием: игра с редакцией, без собственных отступов. */
  subtitle?: ReactNode;
  subtitleClassName?: string;
  description?: ReactNode;
  descriptionClassName?: string;
  contentClassName?: string;
  footer?: ReactNode;
  footerClassName?: string;
}

/**
 * ─── LANDMARK: ENTITY CARD ──────────────────────────────────────────────────
 * Общий каркас карточек персонажа и стола: поверхность, акцент, drag-handle,
 * ссылка-оверлей и слоты содержимого. Без него каждый список
 * держит собственную рамку, и архив неизбежно расходится с дашбордом. Роль,
 * редакция, счётчики и действия остаются в конкретной карточке.
 *
 * Заголовок идёт одной вертикалью: верхние бейджи, название, `subtitle`
 * (плашка игры/редакции), основная мета-строка в `description` и действия.
 * Hover-рамка, тень и фокус-кольцо общие для обеих карточек, чтобы карточка
 * стола и листа читались как один элемент интерфейса.
 *
 * Слой содержимого и футер — соседи: у карточки персонажа футер вынесен за
 * пределы контента, у стола они визуально сходятся в одну колонку за счёт
 * `mt-auto`. Для ссылки-оверлея контент становится `pointer-events-none`, а
 * действия возвращают себе клики отдельно — иначе клик по тексту не открывал
 * бы стол.
 */
export function EntityCard({
  surface = 'raised',
  accent = null,
  dragHandle,
  overlay,
  badges,
  badgesClassName,
  title,
  titleClassName,
  subtitle,
  subtitleClassName,
  description,
  descriptionClassName,
  contentClassName,
  footer,
  footerClassName,
  className,
  children,
  ...rest
}: EntityCardProps) {
  return (
    <div
      {...rest}
      data-card-surface={surface}
      data-card-accent={accent ?? undefined}
      className={cn(
        'bg-card text-card-foreground group relative flex h-full min-w-0 flex-col rounded-lg border shadow-sm transition duration-300',
        'hover:border-primary hover:shadow-primary/10 focus-within:ring-ring focus-within:ring-2 hover:shadow-lg',
        accent && 'border-l-4 border-l-[hsl(var(--card-accent))]',
        className,
      )}
    >
      {dragHandle && (
        <div className="absolute inset-y-0 left-0 z-10 flex w-8 items-center justify-center">
          {dragHandle}
        </div>
      )}
      {overlay}
      <div
        className={cn(
          'relative flex flex-1 flex-col',
          overlay && 'pointer-events-none',
          contentClassName,
        )}
      >
        {badges && (
          <div
            className={cn('flex flex-wrap items-center gap-2', badgesClassName)}
          >
            {badges}
          </div>
        )}
        <h3
          className={cn('text-base font-semibold break-words', titleClassName)}
        >
          {title}
        </h3>
        {subtitle && (
          <div className={cn('mt-2', subtitleClassName)}>{subtitle}</div>
        )}
        {description && (
          <div
            className={cn(
              'text-muted-foreground mt-2 text-xs sm:text-sm',
              descriptionClassName,
            )}
          >
            {description}
          </div>
        )}
        {children}
      </div>
      {footer && (
        <div className={cn('relative mt-auto flex', footerClassName)}>
          {footer}
        </div>
      )}
    </div>
  );
}
