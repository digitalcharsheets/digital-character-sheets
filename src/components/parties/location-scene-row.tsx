'use client';

import { useEffect, useState, type KeyboardEvent } from 'react';

import { MoreHorizontal, Pencil } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from '@/context/language-context';
import { SCENE_PALETTE, type SceneSummaryView } from '@/lib/scene';
import { cn } from '@/lib/utils';

import type { LayoutNotice } from './layout-client';
import { ScenePreview } from './scene-preview';

/**
 * ─── LANDMARK: LOCATION SCENE ROW ─────────────────────────────────────────
 * Строка сцены в обзоре локации: превью, имя, позиция и действия «Показать»,
 * «Редактировать», «Переместить». Имя сцены — кнопка выбора (как клик по
 * плитке на карте); «Показать» в эфир остаётся явной кнопкой. Активная сцена
 * отмечена фоном, рамкой и `aria-current`, а не текстом или бейджем; её
 * кнопка «Показать» скрыта, чтобы не дублировать состояние. В режиме
 * расстановки вместо подписи позиции — поля X/Y; они сохраняются по Enter или
 * потере фокуса, а невалидное число возвращает прежние координаты и
 * показывает подсказку.
 *
 * Превью — GM-`ScenePreview`: токены, HP и маркер скрытых видны мастеру, как
 * в редакторе; на ТВ и игрокам они не попадают из обзора.
 */
export function LocationSceneRow({
  partyId,
  scene,
  x,
  y,
  active,
  selected = false,
  layout,
  canEdit,
  onSelect,
  onShow,
  onEdit,
  onMove,
  onPlace,
  onNotice,
}: {
  partyId: string;
  scene: SceneSummaryView;
  x: number;
  y: number;
  active: boolean;
  /** Сцена выбрана кликом по плитке или строке. */
  selected?: boolean;
  /** Режим «Расставить сцены»: показать поля X/Y. */
  layout: boolean;
  /** GM на десктопе/планшете: кнопки показа, правки и переноса. */
  canEdit: boolean;
  /** Клик по строке вне интерактивных элементов выбирает сцену. */
  onSelect?: () => void;
  onShow: () => void;
  onEdit: () => void;
  onMove: () => void;
  onPlace: (sceneId: string, x: number, y: number) => Promise<void>;
  onNotice: (notice: LayoutNotice) => void;
}) {
  const { t } = useTranslation();
  const [xDraft, setXDraft] = useState(String(x));
  const [yDraft, setYDraft] = useState(String(y));

  useEffect(() => {
    setXDraft(String(x));
    setYDraft(String(y));
  }, [layout, x, y]);

  const resetDrafts = () => {
    setXDraft(String(x));
    setYDraft(String(y));
  };

  const submit = async () => {
    if (!layout) return;
    const nx = Number(xDraft.trim());
    const ny = Number(yDraft.trim());
    if (
      xDraft.trim() === '' ||
      yDraft.trim() === '' ||
      !Number.isInteger(nx) ||
      !Number.isInteger(ny) ||
      nx < 0 ||
      ny < 0
    ) {
      onNotice({ key: 'scenes.positionInvalid' });
      resetDrafts();
      return;
    }
    if (nx === x && ny === y) {
      resetDrafts();
      return;
    }
    try {
      await onPlace(scene.id, nx, ny);
    } catch {
      // Родитель уже показал ошибку (занятая клетка, устаревший список);
      // поля возвращаются к фактической позиции сцены.
      resetDrafts();
    }
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      resetDrafts();
      event.currentTarget.blur();
    }
  };

  return (
    <div
      data-testid="location-scene-row"
      data-scene-id={scene.id}
      data-active={active ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'flex flex-col gap-2 rounded-lg border p-2 transition-colors',
        active ? 'border-primary bg-primary-soft' : 'border-border bg-card',
        !active && selected && 'ring-foreground/40 ring-2',
      )}
    >
      <div className="flex items-start gap-2">
        <div
          aria-hidden
          className="relative h-12 w-20 shrink-0 overflow-hidden rounded"
          style={{
            backgroundColor:
              scene.background === 'paper'
                ? SCENE_PALETTE.paperBase
                : SCENE_PALETTE.mapBase,
          }}
        >
          <ScenePreview partyId={partyId} sceneId={scene.id} rev={scene.rev} />
        </div>
        <div className="min-w-0 flex-1">
          {/* Имя получает всю ширину строки: в узкой панели соседство с
              Show/Edit/⋯ обрезало его до «Collaps…». Длинное имя переносится
              на вторую строку, полный текст остаётся в title. */}
          {onSelect ? (
            <button
              type="button"
              onClick={onSelect}
              title={scene.name}
              className="focus-visible:ring-ring line-clamp-2 w-full rounded text-left text-sm leading-snug font-semibold break-words focus-visible:ring-2 focus-visible:outline-none"
              data-testid="location-scene-select"
            >
              {scene.name}
            </button>
          ) : (
            <p
              title={scene.name}
              className="line-clamp-2 text-sm leading-snug font-semibold break-words"
            >
              {scene.name}
            </p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
            {layout ? null : (
              <p
                className={cn(
                  'text-11px tabular-nums',
                  active
                    ? 'text-primary-soft-foreground'
                    : 'text-muted-foreground',
                )}
                data-testid="location-scene-position"
              >
                {t('scenes.scenePosition', { x, y })}
              </p>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {!active && canEdit ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={t('scenes.showOnAirNamed', { name: scene.name })}
                  title={t('scenes.showOnAir')}
                  onClick={onShow}
                  data-testid="location-show"
                  className="px-2"
                >
                  {t('scenes.show')}
                </Button>
              ) : null}
              {canEdit ? (
                <Button
                  type="button"
                  size="icon-md"
                  variant="outline"
                  aria-label={t('scenes.editNamed', { name: scene.name })}
                  title={t('scenes.openEditor')}
                  onClick={onEdit}
                  data-testid="location-scene-edit"
                >
                  <Pencil className="h-4 w-4" aria-hidden />
                </Button>
              ) : null}
              {canEdit ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      size="icon-md"
                      variant="outline"
                      aria-label={t('scenes.actionsMenu')}
                      title={t('scenes.moreActions')}
                      data-testid="location-scene-menu"
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={onMove}
                      data-testid="location-scene-move"
                    >
                      {t('scenes.moveScene')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {layout ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-1.5">
            <Label
              htmlFor={`location-x-${scene.id}`}
              className={cn(
                'text-xs',
                active
                  ? 'text-primary-soft-foreground'
                  : 'text-muted-foreground',
              )}
            >
              {t('scenes.geometry.x')}
            </Label>
            <Input
              id={`location-x-${scene.id}`}
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={xDraft}
              aria-label={t('scenes.positionXFor', { name: scene.name })}
              data-testid="location-scene-x"
              className="w-20 px-2 text-center tabular-nums"
              onChange={(event) => setXDraft(event.target.value)}
              onBlur={() => void submit()}
              onKeyDown={onInputKeyDown}
            />
          </div>
          <div className="flex items-center gap-1.5">
            <Label
              htmlFor={`location-y-${scene.id}`}
              className={cn(
                'text-xs',
                active
                  ? 'text-primary-soft-foreground'
                  : 'text-muted-foreground',
              )}
            >
              {t('scenes.geometry.y')}
            </Label>
            <Input
              id={`location-y-${scene.id}`}
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={yDraft}
              aria-label={t('scenes.positionYFor', { name: scene.name })}
              data-testid="location-scene-y"
              className="w-20 px-2 text-center tabular-nums"
              onChange={(event) => setYDraft(event.target.value)}
              onBlur={() => void submit()}
              onKeyDown={onInputKeyDown}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
