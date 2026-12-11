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
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { SceneRecord } from '@/lib/parties/scene-types';

/**
 * Диалог конфликта сохранения (`409`): сервер уже принял чужую версию сцены.
 * Молча затирать нельзя — человек выбирает между серверной версией и своей.
 * Пока диалог открыт, автосейв не запускается: это решение пользователя, а
 * не гонка таймеров.
 */
export function SceneConflictDialog({
  remote,
  open,
  onReload,
  onKeepMine,
  onCancel,
}: {
  remote: SceneRecord | null;
  open: boolean;
  onReload: () => void;
  onKeepMine: () => void;
  onCancel: () => void;
}) {
  const { t, language } = useTranslation();
  if (!remote) return null;

  const date = new Date(remote.updatedAt).toLocaleString(
    language === 'ru' ? 'ru-RU' : 'en-US',
    { dateStyle: 'short', timeStyle: 'short' },
  );

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('scenes.conflict')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('scenes.conflictDesc')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="text-muted-foreground text-sm">
          {t('scenes.conflictServer', {
            date,
            primitives: remote.primitives.length,
            tokens: remote.tokens.length,
          })}
        </p>
        <AlertDialogFooter className="flex-wrap gap-2">
          <AlertDialogCancel onClick={onCancel}>
            {t('common.cancel')}
          </AlertDialogCancel>
          <Button type="button" variant="outline" onClick={onReload}>
            {t('scenes.conflictReload')}
          </Button>
          <AlertDialogAction
            onClick={(event) => {
              // Действие в диалоге не закрывает его само: сначала сохраняем,
              // диалог закроет состояние после успешного ответа сервера.
              event.preventDefault();
              onKeepMine();
            }}
          >
            {t('scenes.conflictKeepMine')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
