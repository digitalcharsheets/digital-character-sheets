'use client';

import * as React from 'react';

import { Edit, Save } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useTranslation } from '@/games/plugin-host';

import type { SandboxCharacter } from './types';

/**
 * ─── LANDMARK: SECTION UI HELPERS ─────────────────────────────────────────
 * Один Edit/Save на секцию и одна карточка-обёртка на весь макет. В боевых
 * играх эта кнопка скопирована в каждую секцию (девять копий в D&D 5e), из-за
 * чего `data-testid`, размеры и поведение расходятся. Здесь она одна: новый
 * паттерн копирует вызов, а не реализацию.
 *
 * `SectionHandle` — та часть контракта листа, которую ядро не видит: шапка
 * вызывает `saveAll`, а какая секция что сохраняет, решает игра.
 */
export interface SectionHandle {
  saveAll: () => void;
}

/** Общие пропсы секции: лист, режим правки и уведомление о черновике. */
export interface SandboxSectionProps {
  character: SandboxCharacter;
  showEditButtons: boolean;
  /** Секция сообщает листу, что у неё есть несохранённый черновик. */
  onEditingChange?: (editing: boolean) => void;
}

export function EditSaveButton({
  editing,
  onEdit,
  onSave,
  testId,
}: {
  editing: boolean;
  onEdit: () => void;
  onSave: () => void;
  /** Свой префикс для `data-testid`: в листе несколько кнопок правки. */
  testId?: string;
}) {
  const { t } = useTranslation();
  return editing ? (
    <Button
      data-testid={testId ? `${testId}-save` : 'save-button'}
      aria-label={t('common.save')}
      size="icon"
      className="h-7 w-7"
      onClick={onSave}
    >
      <Save className="h-3.5 w-3.5" />
    </Button>
  ) : (
    <Button
      data-testid={testId ? `${testId}-edit` : 'edit-button'}
      aria-label={t('common.edit')}
      size="icon"
      variant="outline"
      className="h-7 w-7"
      onClick={onEdit}
    >
      <Edit className="h-3.5 w-3.5" />
    </Button>
  );
}

export function SectionCard({
  title,
  editing,
  onEdit,
  onSave,
  showEditButtons,
  testId,
  children,
}: {
  title: string;
  editing: boolean;
  onEdit: () => void;
  onSave: () => void;
  showEditButtons: boolean;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <Card data-testid={testId}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        {(showEditButtons || editing) && (
          <EditSaveButton
            editing={editing}
            onEdit={onEdit}
            onSave={onSave}
            testId={testId}
          />
        )}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}
