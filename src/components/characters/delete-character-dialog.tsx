'use client';

import { Trash2 } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { cn } from '@/lib/utils';

/**
 * Подтверждение удаления листа. Одинаково для компактной и обычной карточки:
 * кнопка-корзина, диалог и тексты не должны расходиться между вёрстками.
 */
export function DeleteCharacterDialog({
  name,
  onDelete,
  size = 'icon',
  triggerVariant = 'destructive',
  triggerLabel,
  triggerTitle,
}: {
  name: string;
  onDelete: () => void;
  /**
   * Размер иконки-триггера. Карточка сама решает, плотная она или тач-цель;
   * диалог не угадывает это по булеву флагу.
   */
  size?: 'icon' | 'dense-icon' | 'touch-icon' | 'sm';
  /** В архиве хватает тихой иконки: красная заливка слишком акцентна. */
  triggerVariant?: 'destructive' | 'ghost' | 'outline';
  /**
   * Текстовая подпись вместо иконки. В архиве действие «Удалить в корзину»
   * должно читаться как у столов, хотя на карточке листа остаётся той же
   * триггер-кнопкой с подтверждением.
   */
  triggerLabel?: string;
  /** Подпись кнопки/подсказки без текста в самой кнопке. */
  triggerTitle?: string;
}) {
  const { t } = useTranslation();

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant={triggerVariant}
          size={size}
          className={cn(
            'shrink-0',
            triggerVariant === 'ghost' && 'text-destructive-soft-foreground',
          )}
          title={triggerTitle ?? triggerLabel ?? t('common.delete')}
          aria-label={triggerTitle ?? triggerLabel ?? t('common.delete')}
          data-testid="delete-character"
        >
          <Trash2
            className={cn('h-3.5 w-3.5 sm:h-4 sm:w-4', triggerLabel && 'mr-2')}
          />
          {triggerLabel}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t('common.confirmDelete')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('common.deleteWarning')}
            {name}.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={onDelete}>
            {t('common.delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
