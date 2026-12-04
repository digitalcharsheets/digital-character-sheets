// src/components/layout/unsaved-restore-banner.tsx

'use client';

import { Button } from '@/components/ui/button';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';

/**
 * Разовый выбор при восстановлении патчей с прошлой сессии, если сервер ушёл
 * вперёд. «Применить» отправляет тот же патч через очередь (409 приводит к
 * одному авто-повтору поверх свежей версии), «Отбросить» удаляет записи.
 * Один UX с живым `409`, без второго диалога.
 */
export function UnsavedRestoreBanner() {
  const { t } = useTranslation();
  const { restoredPatchCount, applyRestoredPatches, discardRestoredPatches } =
    useCharacterContext();

  if (restoredPatchCount === 0) return null;

  return (
    <div
      role="alert"
      data-testid="unsaved-restore-banner"
      className="bg-card fixed top-4 left-1/2 z-40 flex w-[min(92vw,32rem)] flex-col gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg"
    >
      <div>
        <p className="font-medium">{t('common.unsavedRestoreTitle')}</p>
        <p className="text-muted-foreground">
          {t('common.unsavedRestoreDesc')}
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-8"
          onClick={discardRestoredPatches}
        >
          {t('common.unsavedDiscard')}
        </Button>
        <Button
          type="button"
          size="sm"
          className="min-h-8"
          onClick={applyRestoredPatches}
        >
          {t('common.unsavedApply')}
        </Button>
      </div>
    </div>
  );
}
