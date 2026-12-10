// src/components/creation/create-step-header.tsx
'use client';

import { ChevronLeft } from 'lucide-react';

import { Button } from '@/components/ui/button';

/**
 * ─── LANDMARK: CREATE STEP HEADER ─────────────────────────────────────────
 * Заголовок шага мастера создания (персонаж и стол): название, пояснение и
 * кнопка «назад» справа. Один компонент на оба мастера, чтобы кнопки и
 * отступы не разъезжались: пользователь не должен переучиваться между
 * созданием персонажа и созданием стола.
 */
export function CreateStepHeader({
  title,
  description,
  backLabel,
  onBack,
  testId,
}: {
  title: string;
  description: string;
  backLabel: string;
  onBack: () => void;
  testId: string;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-headline text-xl font-semibold break-words">
          {title}
        </h2>
        <p className="text-muted-foreground text-sm">{description}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={onBack}
        className="shrink-0"
        aria-label={backLabel}
        data-testid={testId}
      >
        <ChevronLeft className="mr-2 h-4 w-4" />
        <span className="hidden sm:inline">{backLabel}</span>
      </Button>
    </div>
  );
}
