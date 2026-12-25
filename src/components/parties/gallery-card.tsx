'use client';

import type { HTMLAttributes, ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: GALLERY CARD ───────────────────────────────────────────────
 * Общий каркас карточек библиотеки сцен: локации и одиночной сцены.
 * Превью 16:10, hover-градиент, drag-хендл, верхние действия, название,
 * две мета-строки и одна кнопка «Открыть» живут здесь, поэтому два списка
 * не расходятся по высоте, отступам и раскладке.
 *
 * Клик по превью и кнопка — разные действия: карточка принимает их
 * отдельными колбэками. Меню и кнопку правки передаёт конкретная карточка
 * в `actions`: у локации и сцены разный набор вторичных действий, но место
 * и стиль у них общие.
 */
export interface GalleryCardProps extends Omit<
  HTMLAttributes<HTMLElement>,
  'title'
> {
  preview: ReactNode;
  previewBackground?: string;
  previewLabel: string;
  previewTestId: string;
  onPreview: () => void;
  dragHandle?: ReactNode;
  /** Верхние действия справа: правка, эфир (у сцены), меню. */
  actions?: ReactNode;
  active?: boolean;
  title: ReactNode;
  counts: ReactNode;
  geometry: ReactNode;
  /** Обёртка мета-строк: у локации по ней ищут фокус и тесты. */
  metaTestId?: string;
  openLabel: string;
  openAriaLabel: string;
  openTestId: string;
  onOpen: () => void;
}

export const GALLERY_GRID =
  'grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(16rem,1fr))]';

export const GALLERY_ACTION_BUTTON =
  'rounded-full bg-black/55 text-white shadow-sm hover:bg-black/70 hover:text-white focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none';

export const GALLERY_DRAG_HANDLE =
  'text-muted-foreground/80 flex h-8 w-8 cursor-grab touch-none items-center justify-center rounded-full bg-black/55 text-white shadow-sm transition-opacity hover:bg-black/70 hover:text-white focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none focus-visible:ring-inset active:cursor-grabbing max-sm:opacity-100 sm:opacity-0 sm:group-hover:opacity-100';

export function GalleryCard({
  preview,
  previewBackground,
  previewLabel,
  previewTestId,
  onPreview,
  dragHandle,
  actions,
  active = false,
  title,
  counts,
  geometry,
  metaTestId,
  openLabel,
  openAriaLabel,
  openTestId,
  onOpen,
  className,
  ...rest
}: GalleryCardProps) {
  return (
    <article
      {...rest}
      className={cn(
        'group border-border bg-card flex min-w-0 flex-col overflow-hidden rounded-xl border transition-shadow',
        'hover:border-foreground/20 hover:shadow-md',
        active && 'ring-primary/50 ring-2',
        className,
      )}
    >
      <div
        className="relative aspect-[16/10] w-full overflow-hidden"
        style={
          previewBackground ? { backgroundColor: previewBackground } : undefined
        }
      >
        {preview}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
        <Button
          type="button"
          variant="ghost"
          onClick={onPreview}
          aria-label={previewLabel}
          data-testid={previewTestId}
          className="absolute inset-0 z-10 block! h-full! w-full! rounded-none! bg-transparent! p-0! hover:bg-transparent! focus-visible:ring-2 focus-visible:ring-inset"
        />
        {dragHandle ? (
          <div className="absolute top-2 left-2 z-20">{dragHandle}</div>
        ) : null}
        {actions ? (
          <div className="absolute top-2 right-2 z-20 flex items-center gap-1">
            {actions}
          </div>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
        <div className="min-w-0">
          <h5 className="truncate text-sm font-semibold">{title}</h5>
          <div data-testid={metaTestId}>
            <p className="text-muted-foreground text-11px mt-0.5">{counts}</p>
            <p className="text-muted-foreground text-11px">{geometry}</p>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-auto w-full text-xs"
          onClick={onOpen}
          aria-label={openAriaLabel}
          data-testid={openTestId}
        >
          {openLabel}
        </Button>
      </div>
    </article>
  );
}

export function GalleryEmpty({
  icon,
  title,
  hint,
  testId,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  testId?: string;
}) {
  return (
    <div
      className="border-border flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center"
      data-testid={testId}
    >
      {icon}
      <p className="font-medium">{title}</p>
      <p className="text-muted-foreground text-sm">{hint}</p>
    </div>
  );
}
