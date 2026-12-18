'use client';

import { Pencil } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: LOCATION SELECTED SCENE ────────────────────────────────────
 * Панель выбранной сцены в обзоре локации: имя, позиция и размер, явная
 * кнопка «Показать» у неактивной и усиленная рамка/фон с `aria-current` у
 * активной. Клик по плитке карты только выбирает сцену, поэтому эфир
 * переключается именно здесь (или кнопкой в строке сцены), а не случайным
 * кликом по карте. Текстового бейджа «В эфире» на панели нет: статус стола
 * один на весь экран — в шапке секции «Сцены в локации».
 */
export function LocationSelectedScene({
  scene,
  x,
  y,
  active,
  canEdit,
  onShow,
  onEdit,
}: {
  scene: { name: string; grid: { cols: number; rows: number } };
  x: number;
  y: number;
  active: boolean;
  canEdit: boolean;
  onShow: () => void;
  onEdit: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-testid="location-selected-scene"
      data-active={active ? 'true' : undefined}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'bg-primary-soft/40 rounded-lg border p-2.5',
        active ? 'border-primary ring-primary/40 ring-2' : 'border-primary/50',
      )}
    >
      <p className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">
        {t('scenes.selectedSceneLabel')}
      </p>
      <p
        className="truncate text-sm font-semibold"
        data-testid="location-selected-name"
      >
        {scene.name}
      </p>
      <p className="text-muted-foreground text-[11px] tabular-nums">
        {t('scenes.scenePosition', { x, y })} · {scene.grid.cols}×
        {scene.grid.rows}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {!active && canEdit ? (
          <Button
            type="button"
            size="sm"
            aria-label={t('scenes.showOnAirNamed', { name: scene.name })}
            title={t('scenes.showOnAir')}
            onClick={onShow}
            data-testid="location-selected-show"
          >
            {t('scenes.show')}
          </Button>
        ) : null}
        {canEdit ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onEdit}
            data-testid="location-selected-edit"
          >
            <Pencil className="h-4 w-4" aria-hidden />
            {t('scenes.openEditor')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
