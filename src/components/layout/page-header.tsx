import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: PAGE_HEADER ──────────────────────────────────────────────────
 * Единственный `h1` страницы ядра: eyebrow, заголовок, описание, действия и
 * мета. Живёт в контенте, а не в шапке; на мобильном действия уходят под
 * заголовок и не сжимаются в иконки. `center` — для auth-экранов.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  meta,
  center = false,
  className,
  titleTestId,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  center?: boolean;
  className?: string;
  /** data-testid для h1: на него смотрят smoke/visual login-сценарии. */
  titleTestId?: string;
}) {
  return (
    <div
      className={cn(
        'mb-6 flex flex-col gap-4 sm:mb-8',
        center
          ? 'items-center text-center'
          : 'max-xl:flex-wrap sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className={cn('min-w-0', center && 'flex flex-col items-center')}>
        {eyebrow && (
          <p className="text-muted-foreground text-xs font-semibold tracking-[0.08em] uppercase">
            {eyebrow}
          </p>
        )}
        <h1
          className="font-headline mt-0.5 text-2xl font-bold tracking-tight text-balance sm:text-3xl"
          data-testid={titleTestId}
        >
          {title}
        </h1>
        {description && (
          <p
            className={cn(
              'text-muted-foreground mt-1 text-sm sm:text-base',
              center ? 'max-w-[42ch]' : 'max-w-2xl',
            )}
          >
            {description}
          </p>
        )}
        {meta && (
          <div
            className={cn(
              'mt-3 flex flex-wrap items-center gap-2',
              center && 'justify-center',
            )}
          >
            {meta}
          </div>
        )}
      </div>
      {actions && (
        <div
          className={cn(
            'flex max-w-full min-w-0 flex-wrap items-center gap-2',
            center ? 'justify-center' : 'xl:shrink-0',
          )}
        >
          {actions}
        </div>
      )}
    </div>
  );
}
