'use client';

import type { ReactNode } from 'react';

import { ChevronDown, ChevronRight } from 'lucide-react';

import { CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';

/**
 * Заголовок локальной панели DH2: реквизиция и aptitudes раскрывались двумя
 * копиями одного паттерна, которые разъехались радиусом и размерами текста.
 * Кит держит общую геометрию, а размеры заголовка и шеврона задаёт место.
 */
export function PanelTrigger({
  open,
  title,
  subtitle,
  titleClassName,
  chevronClassName,
  className,
}: {
  open: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  titleClassName?: string;
  chevronClassName?: string;
  className?: string;
}) {
  return (
    <CollapsibleTrigger
      className={cn(
        'hover:bg-accent/40 flex w-full items-center justify-between gap-2 p-3 text-left transition-colors',
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <h4 className={cn('font-semibold', titleClassName)}>{title}</h4>
        {subtitle ? (
          <p className="text-muted-foreground text-xs break-words">
            {subtitle}
          </p>
        ) : null}
      </div>
      {open ? (
        <ChevronDown className={cn('shrink-0', chevronClassName)} />
      ) : (
        <ChevronRight className={cn('shrink-0', chevronClassName)} />
      )}
    </CollapsibleTrigger>
  );
}
