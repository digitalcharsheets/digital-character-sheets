'use client';

import type { ReactNode } from 'react';

import { Loader2, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';

/**
 * ─── LANDMARK: CHARACTER PICKER ───────────────────────────────────────────
 * Общая оболочка списка «свои листы этой редакции» для диалога доступа:
 * загрузка, ошибка, пустое состояние и компактная строка с чекбоксом.
 *
 * Своего скролла у списка нет намеренно: длинный список прокручивает сам
 * диалог, иначе внутри модалки появляется второй скроллбар, а на телефоне —
 * вложенная прокрутка, в которую легко промахнуться.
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
  return <ul className="space-y-1">{children}</ul>;
}

/**
 * «Убрать из стола» у уже выданного листа. Иконочная кнопка с тач-целью
 * 40 px на телефоне: в компактной строке текстовая кнопка вытесняла имя
 * листа, а промах по крестику — обычное дело.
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
      size="icon-xs-touch"
      variant="ghost"
      className="text-destructive-soft-foreground"
      onClick={onClick}
      aria-label={label}
      data-testid={testId}
    >
      <X aria-hidden />
    </Button>
  );
}

export function CharacterPickerRow({
  id,
  checked,
  onToggle,
  label,
  badges,
  headerAction,
  children,
  testId,
  checkboxTestId,
}: {
  id: string;
  checked: boolean;
  onToggle: () => void;
  label: string;
  /** Статусы строки: «в столе», «мой персонаж», «только сводка». */
  badges?: ReactNode;
  headerAction?: ReactNode;
  children?: ReactNode;
  testId?: string;
  checkboxTestId?: string;
}) {
  return (
    <li className="rounded-md border p-2" data-testid={testId}>
      <div className="flex items-start gap-2">
        <Checkbox
          id={id}
          checked={checked}
          onCheckedChange={onToggle}
          className="mt-0.5"
          data-testid={checkboxTestId ?? `${id}-checkbox`}
        />
        <div className="min-w-0 flex-1">
          <label
            htmlFor={id}
            className="block cursor-pointer text-sm font-medium break-words"
          >
            {label}
          </label>
          {badges && (
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {badges}
            </div>
          )}
        </div>
        {headerAction}
      </div>
      {checked && children}
    </li>
  );
}
