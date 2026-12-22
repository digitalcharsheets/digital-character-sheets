'use client';

import Link from 'next/link';

import { AlertTriangle } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';

/**
 * ─── LANDMARK: UNAVAILABLE STATE ──────────────────────────────────────────
 * Экран вместо бесконечного индикатора загрузки: лист не найден или список
 * персонажей не загрузился. Всегда есть выход — «Повторить» (если ошибка
 * сетевая) и «Вернуться на главную». Без этого сбой сети/прокси выглядел как
 * зависшее приложение.
 */
export function UnavailableState({
  testId,
  title,
  description,
  actionLabel,
  onAction,
  backHref = '/',
  backLabel,
  layout = 'sheet',
}: {
  testId: string;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Куда ведёт вторая кнопка; по умолчанию — дашборд. */
  backHref?: string;
  backLabel?: string;
  /**
   * `shell` — экран ядра: шапка, карточка и подвал в одной колонке
   * `--shell-max` (1152), как остальные страницы ядра и столов.
   * `sheet` — лист персонажа/share: их широкая рамка `--content-max` остаётся
   * прежней, чтобы ошибка не «прыгала» относительно листа.
   */
  layout?: 'shell' | 'sheet';
}) {
  const { t } = useTranslation();
  const shell = layout === 'shell';

  return (
    <AppFrame
      width={shell ? 'standard' : 'full'}
      variant={shell ? 'compact' : 'plain'}
      header={{}}
    >
      <div className="flex flex-1 items-center justify-center">
        <Card className="w-full max-w-md" data-testid={testId}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="text-destructive-soft-foreground h-5 w-5" />
              {title}
            </CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {actionLabel && onAction && (
              <Button onClick={onAction}>{actionLabel}</Button>
            )}
            <Button variant="outline" asChild>
              <Link href={backHref}>
                {backLabel ?? t('common.backToDashboard')}
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </AppFrame>
  );
}
