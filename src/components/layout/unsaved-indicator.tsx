// src/components/layout/unsaved-indicator.tsx

'use client';

import { usePathname } from 'next/navigation';

import { RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';

/**
 * Индикатор «есть несохранённое» на дашборде и листе. Виден, пока очередь
 * держит правку (в том числе окончательно неудачную): пользователь должен
 * знать, что на сервере этих данных ещё нет, и иметь кнопку повтора без
 * перезагрузки. В гостевом режиме не рендерится.
 */
export function UnsavedIndicator() {
  const pathname = usePathname();
  const { t } = useTranslation();
  const { hasPendingSaves, retryPendingSaves, readOnly } =
    useCharacterContext();

  if (readOnly) return null;
  const onSheet = pathname?.startsWith('/character/') ?? false;
  if (pathname !== '/' && !onSheet) return null;
  if (!hasPendingSaves()) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="unsaved-indicator"
      className="bg-card fixed bottom-20 left-1/2 z-40 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-lg border px-4 py-2.5 text-sm shadow-lg"
    >
      <span>{t('common.unsavedIndicator')}</span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-8"
        onClick={retryPendingSaves}
      >
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
        {t('common.retry')}
      </Button>
    </div>
  );
}
