'use client';

import type { ReactNode } from 'react';

import { Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';

/**
 * ─── LANDMARK: CHARACTER PICKER ───────────────────────────────────────────
 * Общая оболочка списка «свои листы этой редакции» для двух диалогов:
 * привязка PC игроком и добавление NPC мастером. Загрузка, ошибка, пустое
 * состояние и строка с чекбоксом не должны расходиться между ними.
 */
export function CharacterPickerShell({
  loading,
  failed,
  onRetry,
  loadingText,
  failedText,
  retryText,
  isEmpty,
  empty,
  children,
}: {
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  loadingText: string;
  failedText: string;
  retryText: string;
  isEmpty: boolean;
  empty: ReactNode;
  children: ReactNode;
}) {
  if (loading) {
    return (
      <div className="text-muted-foreground flex items-center gap-2 text-sm">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        {loadingText}
      </div>
    );
  }
  if (failed) {
    return (
      <div className="space-y-2">
        <p className="text-muted-foreground text-sm">{failedText}</p>
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          {retryText}
        </Button>
      </div>
    );
  }
  if (isEmpty) return <>{empty}</>;
  return (
    <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">{children}</ul>
  );
}

/**
 * «Убрать из стола» у уже выданного листа. Общая кнопка для PC и NPC: оба
 * диалога снимают грант одним и тем же действием, поэтому разметка живёт
 * здесь, а не копией в каждом.
 */
export function CharacterPickerRemove({
  onClick,
  testId,
  label,
}: {
  onClick: () => void;
  testId: string;
  label: string;
}) {
  return (
    <Button
      type="button"
      size="xs"
      variant="ghost"
      className="text-destructive-soft-foreground"
      onClick={onClick}
      data-testid={testId}
    >
      {label}
    </Button>
  );
}

export function CharacterPickerRow({
  id,
  checked,
  onToggle,
  label,
  headerAction,
  children,
  testId,
  checkboxTestId,
}: {
  id: string;
  checked: boolean;
  onToggle: () => void;
  label: string;
  headerAction?: ReactNode;
  children?: ReactNode;
  testId?: string;
  checkboxTestId?: string;
}) {
  return (
    <li className="rounded-md border p-2" data-testid={testId}>
      <div className="flex items-center gap-3">
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={onToggle}
          data-testid={checkboxTestId ?? `${id}-checkbox`}
        />
        <label
          htmlFor={id}
          className="min-w-0 flex-1 cursor-pointer text-sm font-medium"
        >
          {label}
        </label>
        {headerAction}
      </div>
      {checked && children}
    </li>
  );
}
