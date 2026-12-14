'use client';

import { Edit, Save } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';

/**
 * ─── LANDMARK: EDIT SAVE BAR ───────────────────────────────────────────────
 * Общая кнопка «править / сохранить» для секций листа. Раньше она была
 * скопирована в каждую секцию (DH1/DH2 — helper-файлы, D&D — девять копий,
 * sandbox — ещё одна), и `data-testid`, размеры и вариант кнопки расходились.
 *
 * Внешний вид каждой редакции сохраняется пропсами: DH и sandbox рисуют
 * иконку `h-3.5 w-3.5` и основную кнопку сохранения, D&D 5e — `h-4 w-4` и
 * `variant="ghost"`. По умолчанию — вариант DH/sandbox.
 */
export interface EditSaveBarProps {
  editing: boolean;
  onEdit: () => void;
  onSave: () => void;
  /** Свой префикс для `data-testid`: в одной секции бывает несколько кнопок. */
  testId?: string;
  /** Вариант кнопки сохранения: `ghost` у D&D 5e, по умолчанию primary. */
  saveVariant?: 'default' | 'ghost';
  /** Класс иконок: `h-4 w-4` у D&D 5e, по умолчанию `h-3.5 w-3.5`. */
  iconClassName?: string;
}

export function EditSaveBar({
  editing,
  onEdit,
  onSave,
  testId,
  saveVariant = 'default',
  iconClassName = 'h-3.5 w-3.5',
}: EditSaveBarProps) {
  const { t } = useTranslation();
  return editing ? (
    <Button
      data-testid={testId ? `${testId}-save` : 'save-button'}
      aria-label={t('common.save')}
      size="icon-sm"
      variant={saveVariant === 'ghost' ? 'ghost' : 'default'}
      onClick={onSave}
    >
      <Save className={iconClassName} />
    </Button>
  ) : (
    <Button
      data-testid={testId ? `${testId}-edit` : 'edit-button'}
      aria-label={t('common.edit')}
      size="icon-sm"
      variant="outline"
      onClick={onEdit}
    >
      <Edit className={iconClassName} />
    </Button>
  );
}
