'use client';

import type { ReactNode } from 'react';

import { ChevronDown } from 'lucide-react';

import { CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';

/**
 * Заголовок-раскрытие телефонной секции: на телефоне это кликабельная строка
 * с шевроном, на широком экране триггер отключён — секция раскрыта всегда.
 * Заменяет одинаковые `CollapsibleTrigger asChild` в листах обеих редакций.
 */
export function PhoneSectionToggle({
  open,
  label,
  disabled = false,
}: {
  open: boolean;
  label: ReactNode;
  disabled?: boolean;
}) {
  return (
    <CollapsibleTrigger asChild disabled={disabled}>
      <div
        className={cn('flex items-center gap-2', !disabled && 'cursor-pointer')}
      >
        <h4 className="text-lg font-semibold">{label}</h4>
        {!disabled && (
          <ChevronDown
            className={cn('h-4 w-4 transition-transform', open && 'rotate-180')}
          />
        )}
      </div>
    </CollapsibleTrigger>
  );
}
