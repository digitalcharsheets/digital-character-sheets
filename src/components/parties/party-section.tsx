// src/components/parties/party-section.tsx
'use client';

import type { ReactNode } from 'react';

import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';

/**
 * Общая обвязка секции стола: подсказка + кнопка добавления, состояния
 * загрузки/ошибки/пустоты. Заметки, раздатки и журнал отличаются только
 * содержимым, поэтому ветки состояний живут здесь, а не в трёх копиях.
 */
export function PartySectionHeader({
  hint,
  addLabel,
  onAdd,
}: {
  hint: string;
  addLabel?: string;
  onAdd?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-muted-foreground text-sm">{hint}</p>
      {addLabel && onAdd && (
        <Button size="sm" onClick={onAdd}>
          <Plus aria-hidden className="mr-2 h-4 w-4" />
          {addLabel}
        </Button>
      )}
    </div>
  );
}

/** Пара иконочных кнопок «изменить/удалить» для документа или сессии. */
export function DocActions({
  onView,
  onEdit,
  onDelete,
}: {
  /** Просмотр документа в окне (Markdown); у игрока кнопки правки/удаления нет. */
  onView?: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex gap-1">
      {onView ? (
        <Button
          size="icon-sm-touch"
          variant="ghost"
          aria-label={t('common.view')}
          title={t('common.view')}
          onClick={onView}
          data-testid="doc-view"
        >
          <Eye aria-hidden className="h-3.5 w-3.5" />
        </Button>
      ) : null}
      <Button
        size="icon-sm-touch"
        variant="ghost"
        aria-label={t('common.edit')}
        title={t('common.edit')}
        onClick={onEdit}
      >
        <Pencil aria-hidden className="h-3.5 w-3.5" />
      </Button>
      <Button
        size="icon-sm-touch"
        variant="ghost"
        aria-label={t('common.delete')}
        title={t('common.delete')}
        onClick={onDelete}
      >
        <Trash2 aria-hidden className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

export function PartySectionState({
  loading,
  failed,
  onRetry,
  isEmpty,
  emptyTitle,
  emptyTestId,
  children,
}: {
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  isEmpty: boolean;
  emptyTitle: string;
  emptyTestId: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();

  if (loading) {
    return <Skeleton className="h-28 w-full rounded-lg" />;
  }

  if (failed) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-lg border p-4">
        <p className="text-sm">{t('parties.loadSectionFailed')}</p>
        <Button size="sm" variant="outline" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div className="rounded-lg border p-4" data-testid={emptyTestId}>
        <p className="font-medium">{emptyTitle}</p>
      </div>
    );
  }

  return <>{children}</>;
}
