'use client';

import { X } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { SceneBackground, SceneGrid } from '@/lib/scene';

import { sceneLocationCompatibility, type LayoutNotice } from './layout-client';
import { backgroundLabel, gridCellLabel } from './layout-labels';

/**
 * Общие части диалогов раскладки: ошибка сервера, предупреждение с
 * подтверждением и список несовпадений сетки/фона. Один вид на все диалоги
 * библиотеки и обзора — иначе одинаковые сообщения обрастали бы разными
 * формулировками и вёрсткой.
 */
export function LayoutErrorAlert({
  notice,
  onDismiss,
  testId,
}: {
  notice: LayoutNotice | null;
  /** Показать крестик закрытия (для баннеров страницы, не для диалогов). */
  onDismiss?: () => void;
  testId?: string;
}) {
  const { t } = useTranslation();
  if (!notice) return null;
  return (
    <Alert variant="destructive" data-testid={testId}>
      <AlertDescription
        className={
          onDismiss ? 'flex items-start justify-between gap-2' : undefined
        }
      >
        <span>{t(notice.key, notice.vars)}</span>
        {onDismiss ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('common.close')}
            onClick={onDismiss}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

/** Предупреждение с заголовком и пояснением: шаг подтверждения переноса. */
export function LayoutWarning({
  title,
  description,
  testId,
}: {
  title: string;
  description: string;
  testId?: string;
}) {
  return (
    <Alert variant="warning" data-testid={testId}>
      <AlertDescription className="space-y-1">
        <p className="font-medium">{title}</p>
        <p>{description}</p>
      </AlertDescription>
    </Alert>
  );
}

/**
 * Подпись под целью переноса: свободная клетка или имя сцены, занявшей 0,0.
 * Одинакова в диалогах добавления и переноса, чтобы мастер читал одну и ту
 * же причину блокировки.
 */
export function TargetPlacementNote({
  blockerName,
  locationName,
}: {
  blockerName?: string;
  locationName: string;
}) {
  const { t } = useTranslation();
  if (blockerName) {
    return (
      <p className="text-warning text-xs">
        {t('scenes.moveTargetOccupied', {
          location: locationName,
          scene: blockerName,
        })}
      </p>
    );
  }
  return (
    <p className="text-muted-foreground text-xs">
      {t('scenes.moveTargetLocationHint')}
    </p>
  );
}

/**
 * Почему сцену нельзя поставить в локацию: несовпадение сетки и/или фона.
 * Показывается в диалогах добавления и переноса, чтобы мастер видел, что
 * именно чинить, а не общее «нельзя».
 */
export function MismatchList({
  scene,
  location,
}: {
  scene: {
    grid: Pick<SceneGrid, 'unit' | 'size'>;
    background: SceneBackground;
  };
  location: {
    grid: Pick<SceneGrid, 'unit' | 'size'>;
    background: SceneBackground;
  };
}) {
  const { t } = useTranslation();
  const compat = sceneLocationCompatibility(scene, location);
  if (compat.compatible) return null;
  return (
    <div className="space-y-0.5 text-xs">
      {!compat.gridOk ? (
        <p className="text-warning">
          {t('scenes.mismatchGrid', {
            sceneGrid: gridCellLabel(scene.grid, t),
            locationGrid: gridCellLabel(location.grid, t),
          })}
        </p>
      ) : null}
      {!compat.backgroundOk ? (
        <p className="text-warning">
          {t('scenes.mismatchBackground', {
            sceneBackground: backgroundLabel(scene.background, t),
            locationBackground: backgroundLabel(location.background, t),
          })}
        </p>
      ) : null}
    </div>
  );
}
