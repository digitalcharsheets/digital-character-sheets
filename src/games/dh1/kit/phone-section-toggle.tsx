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
  // На широком экране секция раскрыта всегда: триггер отключён, и Radix не
  // должен вешать aria-expanded на `div` — у него нет роли кнопки. На
  // телефоне это настоящая кнопка: она фокусируется и работает с клавиатуры.
  if (disabled) {
    return (
      <div className="flex items-center gap-2">
        <h4 className="text-lg font-semibold">{label}</h4>
      </div>
    );
  }
  return (
    <CollapsibleTrigger asChild>
      <button
        type="button"
        className="flex cursor-pointer items-center gap-2 text-left"
      >
        <h4 className="text-lg font-semibold">{label}</h4>
        <ChevronDown
          className={cn('h-4 w-4 transition-transform', open && 'rotate-180')}
        />
      </button>
    </CollapsibleTrigger>
  );
}
