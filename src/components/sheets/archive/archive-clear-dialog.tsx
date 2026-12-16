'use client';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useTranslation } from '@/context/language-context';

import type { Tab } from './archive-model';

/**
 * Подтверждение очистки вкладки. Очистка архива уводит записи в корзину на
 * ограниченный срок, очистка корзины удаляет их навсегда, — поэтому действие
 * спрашивает подтверждение. Диалог управляется снаружи: его открывает кнопка
 * вкладки, а закрывает само действие.
 */
export function ArchiveClearDialog({
  target,
  onClose,
  onConfirm,
}: {
  /** `null` — диалог закрыт; иначе очищаем эту вкладку. */
  target: Tab | null;
  onClose: () => void;
  onConfirm: (which: Tab) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <AlertDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {target === 'trash'
              ? t('common.clearTrashConfirmTitle')
              : t('common.clearArchiveConfirmTitle')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {target === 'trash'
              ? t('common.clearTrashConfirmDesc')
              : t('common.clearArchiveConfirmDesc')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => target && void onConfirm(target)}
            data-testid="confirm-clear"
          >
            {target === 'trash'
              ? t('common.clearTrash')
              : t('common.clearArchive')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
