'use client';

import type { ReactNode } from 'react';

import { ChevronDown, ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';

/**
 * Триггеры раскрытия листа DH1: заголовок секции, строка списка и иконочная
 * кнопка. Разметка и состояния жили в трёх секциях копиями и разъехались
 * (hover `accent` против `accent/50`, разные шевроны); теперь это один паттерн.
 */

/** Заголовок секции: крупный (Skills/Talents) или мелкий (блок «Инфо»). */
export function SectionTrigger({
  open,
  variant = 'section',
  children,
}: {
  open: boolean;
  variant?: 'section' | 'label';
  children: ReactNode;
}) {
  if (variant === 'label') {
    return (
      <CollapsibleTrigger className="hover:text-foreground flex items-center gap-1 text-left transition-colors">
        {children}
        {open ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </CollapsibleTrigger>
    );
  }
  return (
    <CollapsibleTrigger className="hover:bg-accent hover:text-accent-foreground ring-offset-background focus-visible:ring-ring -ml-2 flex items-center gap-2 rounded-md px-2 py-1 transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none">
      {open ? (
        <ChevronDown className="h-5 w-5" />
      ) : (
        <ChevronRight className="h-5 w-5" />
      )}
      {children}
    </CollapsibleTrigger>
  );
}

/** Строка списка, которая раскрывает подробности: талант, предмет. */
export function RowTrigger({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <CollapsibleTrigger
      className={cn(
        'hover:bg-accent/50 -mx-2 flex w-full items-center justify-between rounded px-2 py-1 text-left transition-colors [&[data-state=open]>svg]:rotate-180',
        className,
      )}
    >
      {children}
    </CollapsibleTrigger>
  );
}

/** Иконочная кнопка раскрытия: шеврон поворачивается по состоянию. */
export function IconTrigger({ open, label }: { open: boolean; label: string }) {
  return (
    <CollapsibleTrigger asChild>
      <Button size="icon" variant="ghost">
        <ChevronRight
          className={cn('h-4 w-4 transition-transform', open && 'rotate-90')}
        />
        <span className="sr-only">{label}</span>
      </Button>
    </CollapsibleTrigger>
  );
}
