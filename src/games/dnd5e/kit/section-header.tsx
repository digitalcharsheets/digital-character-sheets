'use client';

import { ChevronDown, ChevronUp } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { CollapsibleTrigger } from '@/components/ui/collapsible';

/**
 * Заголовок секции листа D&D: крупный `h2` внутри «тихой» кнопки, шеврон
 * вверх/вниз. Паттерн повторялся в `companions` и `spells` копией; теперь он
 * один. Кит композирует ядро (`@/components/ui/*`), а не копирует его.
 */
export function SectionHeader({
  open,
  title,
}: {
  open: boolean;
  title: string;
}) {
  return (
    <CollapsibleTrigger asChild>
      <Button
        variant="ghost"
        size="sm"
        className="flex h-auto items-center gap-2 p-0 hover:bg-transparent max-md:min-h-10"
      >
        <h2 className="font-headline text-2xl font-bold">{title}</h2>
        {open ? (
          <ChevronUp className="h-5 w-5" />
        ) : (
          <ChevronDown className="h-5 w-5" />
        )}
      </Button>
    </CollapsibleTrigger>
  );
}
