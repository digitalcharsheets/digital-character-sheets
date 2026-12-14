'use client';

import * as React from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EditSaveBar } from '@/games/plugin-host';

import type { SandboxCharacter } from '../types';

/**
 * ─── LANDMARK: SECTION UI HELPERS ─────────────────────────────────────────
 * Один Edit/Save на секцию и одна карточка-обёртка на весь макет. В боевых
 * играх эта кнопка скопирована в каждую секцию (девять копий в D&D 5e), из-за
 * чего `data-testid`, размеры и поведение расходятся. Здесь она одна: новый
 * паттерн копирует вызов, а не реализацию.
 */

/** Общие пропсы секции: лист, режим правки и уведомление о черновике. */
export interface SandboxSectionProps {
  character: SandboxCharacter;
  showEditButtons: boolean;
  /** Секция сообщает листу, что у неё есть несохранённый черновик. */
  onEditingChange?: (editing: boolean) => void;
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
          <EditSaveBar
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
