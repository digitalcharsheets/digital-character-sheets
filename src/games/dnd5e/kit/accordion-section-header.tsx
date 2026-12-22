'use client';

import type { ReactNode } from 'react';

import { AccordionTrigger } from '@/components/ui/accordion';
import { CardHeader } from '@/components/ui/card';

import { MicroTitle } from './micro-title';

/**
 * Заголовок карточки-аккордеона D&D: `CardHeader` + `AccordionTrigger` +
 * микро-заголовок и слот действий справа. Паттерн повторялся в
 * character-info, divine-boons и progression; каждый собирал свои классы.
 */
export function AccordionSectionHeader({
  title,
  children,
}: {
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <CardHeader className="bg-muted/5 flex flex-row items-center justify-between px-4 pt-2 pb-2">
      {/* Телефону нужна зона нажатия 40 px: сам заголовок 10 px, поэтому
          высоту задаёт триггер, а не только padding карточки. */}
      <AccordionTrigger className="flex flex-1 items-center justify-between py-0 hover:no-underline max-md:min-h-10">
        <MicroTitle>{title}</MicroTitle>
      </AccordionTrigger>
      {children}
    </CardHeader>
  );
}
