'use client';

import Link from 'next/link';

import {
  AlertTriangle,
  FileWarning,
  LogIn,
  RefreshCw,
  SearchX,
  ServerCrash,
  ShieldX,
  TimerOff,
  WifiOff,
} from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';
import {
  useBackNavigation,
  useInvalidateCurrentPlace,
} from '@/hooks/use-smart-back';
import {
  ERROR_PAGE_ACTIONS,
  errorHeaderAction,
  type ErrorPageCode,
} from '@/lib/error-pages';
import { isPlainLeftClick } from '@/lib/navigation-click';

/**
 * ─── LANDMARK: ERROR SCREEN ────────────────────────────────────────────────
 * Один экран для всех статусов: 404 больше не отдаёт английскую заглушку
 * Next, 401/403 объясняют, что делать, а 429/503 не выглядят как падение
 * всего приложения. Код, заголовок и подсказка берутся из словаря
 * (`error.<code>.*`), поэтому экран одинаково выглядит на обеих локалях.
 *
 * `retry` — не перезагрузка: граница рендера перерисовывает сегмент и
 * сохраняет несохранённый ввод. `reload` нужен там, где состояние вкладки
 * уже разошлось с сервером (обновление сборки, конфликт версий).
 *
 * Экран ошибки — не место возврата: текущая запись инвалидируется, стрелка
 * шапки скрыта, а действия живут в карточке. «Back» показывается только при
 * наличии предыдущего места и ведёт к нему; «Back to Dashboard» —
 * back-like (шаг по истории к `/`, иначе замена записи), чтобы не оставлять
 * мёртвый адрес ошибки в истории.
 */
export function ErrorScreen({
  code,
  testId,
  digest,
  title,
  description,
  onRetry,
}: {
  code: ErrorPageCode;
  testId?: string;
  /** `digest` из Next error boundary: помогает найти ошибку в логах. */
  digest?: string;
  /** Переопределение текста (например, для конкретного экрана). */
  title?: string;
  description?: string;
  /** Повтор рендера сегмента; без него кнопка «Повторить» не показывается. */
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  const actions = ERROR_PAGE_ACTIONS[code];
  const { canGoBack, goToPrevious, navigateBackTo } = useBackNavigation();
  useInvalidateCurrentPlace();

  const heading = title ?? t(`error.${code}.title`);
  const hint = description ?? t(`error.${code}.description`);

  return (
    <AppFrame
      variant="plain"
      width="compact"
      header={{ authAction: errorHeaderAction(code), back: false }}
    >
      <div className="flex flex-1 items-center justify-center py-6">
        <Card
          className="w-full max-w-lg"
          data-testid={testId ?? `error-page-${code}`}
          data-error-code={code}
        >
          <CardContent className="flex flex-col items-center gap-4 p-6 text-center sm:p-8">
            <div className="border-destructive/25 bg-destructive-soft inline-flex h-12 w-12 items-center justify-center rounded-full border">
              {errorIcon(code)}
            </div>

            <div className="space-y-2">
              <h1 className="font-headline text-2xl font-bold tracking-tight text-balance sm:text-3xl">
                {heading}
              </h1>
              <p className="text-muted-foreground text-sm text-pretty sm:text-base">
                {hint}
              </p>
              <p
                className="text-muted-foreground/70 font-mono text-xs"
                aria-label={t('error.statusLabel')}
              >
                {`HTTP ${code}`}
              </p>
            </div>

            <div className="mt-2 flex w-full flex-col gap-2 border-t pt-4 sm:flex-row sm:flex-wrap sm:justify-center">
              {actions.retry && onRetry && (
                <Button onClick={onRetry} className="w-full sm:w-auto">
                  {t('common.retry')}
                </Button>
              )}
              {actions.reload && (
                <Button
                  variant={actions.retry && onRetry ? 'outline' : 'default'}
                  onClick={() => window.location.reload()}
                  className="w-full sm:w-auto"
                >
                  {t('common.reloadPage')}
                </Button>
              )}
              {actions.login && (
                <Button asChild className="w-full sm:w-auto">
                  <Link href="/login">{t('common.signIn')}</Link>
                </Button>
              )}
              {actions.home && (
                <Button variant="outline" asChild className="w-full sm:w-auto">
                  <Link
                    href="/"
                    onClick={(event) => {
                      if (!isPlainLeftClick(event)) return;
                      event.preventDefault();
                      navigateBackTo('/');
                    }}
                  >
                    {t('common.backToDashboard')}
                  </Link>
                </Button>
              )}
              {actions.back && canGoBack && (
                <Button
                  variant="ghost"
                  onClick={goToPrevious}
                  className="w-full sm:w-auto"
                >
                  {t('common.back')}
                </Button>
              )}
            </div>

            {digest && (
              <p className="text-muted-foreground/70 font-mono text-xs">
                <span data-testid="error-digest">{`digest: ${digest}`}</span>
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </AppFrame>
  );
}

/** Иконка по смыслу статуса; импорт статический — экран грузится только на ошибке. */
function errorIcon(code: ErrorPageCode) {
  // Сильный destructive — заливка кнопки; на мягком фоне читается его soft-пара.
  const className = 'text-destructive-soft-foreground h-5 w-5 shrink-0';
  switch (code) {
    case 401:
      return <LogIn className={className} />;
    case 403:
      return <ShieldX className={className} />;
    case 404:
      return <SearchX className={className} />;
    case 409:
      return <RefreshCw className={className} />;
    case 413:
      return <FileWarning className={className} />;
    case 429:
      return <TimerOff className={className} />;
    case 500:
      return <ServerCrash className={className} />;
    case 503:
      return <WifiOff className={className} />;
    default:
      return <AlertTriangle className={className} />;
  }
}
