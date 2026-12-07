'use client';

import type { ReactNode } from 'react';

import { Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { useTranslation } from '@/context/language-context';

/**
 * Общий низ админских диалогов: «Отмена» и основная кнопка. Вынесен, чтобы
 * create/edit/delete не дублировали разметку и состояние загрузки.
 */
export function AdminDialogActions({
  busy,
  submitLabel,
  submitVariant = 'default',
  submitIcon,
  submitDisabled,
  onCancel,
}: {
  busy: boolean;
  submitLabel: string;
  submitVariant?: 'default' | 'destructive';
  submitIcon?: ReactNode;
  submitDisabled?: boolean;
  onCancel: () => void;
}) {
  const { t } = useTranslation();

  return (
    <DialogFooter className="gap-2">
      <Button
        type="button"
        variant="outline"
        onClick={onCancel}
        disabled={busy}
      >
        {t('common.cancel')}
      </Button>
      <Button
        type="submit"
        variant={submitVariant}
        disabled={busy || submitDisabled}
      >
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : submitIcon}
        {submitLabel}
      </Button>
    </DialogFooter>
  );
}
