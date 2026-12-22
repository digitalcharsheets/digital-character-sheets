'use client';

import * as React from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

import type { SandboxCharacter } from '../types';

/**
 * ─── LANDMARK: SECTION UI HELPERS ─────────────────────────────────────────
 * Одна карточка-обёртка на весь макет. Режим правки общий (`editMode` из
 * контекста), поэтому карточка больше не рисует собственных карандашей и
 * дискет: единый тумблер живёт в шапке и мобильном рейле.
 */

/** Общие пропсы секции: лист целиком; режим правки секции берут из контекста. */
export interface SandboxSectionProps {
  character: SandboxCharacter;
}

export function SectionCard({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <Card data-testid={testId}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        {/* README обещает Forum у заголовков секций: `.font-headline` в
            sheet.module.css подключает DHForum под `[data-system='sandbox']`. */}
        <CardTitle className="font-headline text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}
