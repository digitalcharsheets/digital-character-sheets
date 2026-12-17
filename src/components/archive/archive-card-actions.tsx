'use client';

import type { ReactNode } from 'react';

import { ArchiveRestore, Trash2, Undo2 } from 'lucide-react';

import { Button } from '@/components/ui/button';

/**
 * ─── LANDMARK: ARCHIVE CARD ACTIONS ─────────────────────────────────────────
 * Один ряд действий для всех карточек архива и корзины: восстановление и
 * удаление. Ширина и позиция одинаковы у листа и стола, у архива и корзины;
 * меняются только подпись/иконка состояния. Раньше карточка листа растягивала
 * первичную кнопку, стол в архиве держал текст «Удалить в корзину», а корзина
 * стола — красную иконку, поэтому низ карточек выглядел разнородно.
 */
export function ArchiveCardActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-end gap-2">
      {children}
    </div>
  );
}

export function ArchiveRestoreButton({
  kind,
  label,
  onClick,
  disabled,
  testId,
}: {
  kind: 'archive' | 'trash';
  label: string;
  onClick: () => void;
  disabled?: boolean;
  testId: string;
}) {
  const Icon = kind === 'archive' ? ArchiveRestore : Undo2;
  return (
    <Button
      type="button"
      size="touch"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
    >
      <Icon aria-hidden className="mr-2 h-4 w-4" />
      {label}
    </Button>
  );
}

export function ArchiveDangerButton({
  title,
  onClick,
  disabled,
  testId,
}: {
  title: string;
  onClick: () => void;
  disabled?: boolean;
  testId: string;
}) {
  return (
    <Button
      type="button"
      variant="destructive"
      size="touch-icon"
      className="shrink-0"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      data-testid={testId}
    >
      <Trash2 aria-hidden className="h-4 w-4" />
    </Button>
  );
}
