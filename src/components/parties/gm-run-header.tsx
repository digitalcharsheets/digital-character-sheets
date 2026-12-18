'use client';

import {
  ChevronLeft,
  Eye,
  EyeOff,
  Monitor,
  MonitorPlay,
  Pencil,
  Redo2,
  Undo2,
} from 'lucide-react';

import type { OcclusionMode } from '@/components/scene/use-occlusion-mode';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/context/language-context';
import type { SceneRecord } from '@/lib/scene';
import { cn } from '@/lib/utils';

import { GmRunTvStatus } from './gm-run-tv-status';
import type { TvViewSetting } from './use-tv-view';

/**
 * ─── LANDMARK: GM RUN HEADER ──────────────────────────────────────────────
 * Верхняя полоса ведения: «Ведение», активная сцена с локацией/главой,
 * статус ТВ, состояние автосохранения, undo/redo состояния токенов и два
 * явных выхода — «Редактировать сцену» (в overlay редактора) и «Назад в стол»
 * (во вкладку «Сцены»). На телефоне остаются только название, статус ТВ и
 * возврат: экран там read-only.
 */
export function GmRunHeader({
  partyId,
  scene,
  context,
  isActive,
  readOnly,
  saving,
  dirty,
  saveStatus,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSaveNow,
  onEditScene,
  onBack,
  onActivate,
  tvView,
  tvViewBusy,
  onTvViewChange,
  occlusionMode,
  onToggleOcclusion,
}: {
  partyId: string;
  scene: SceneRecord | null;
  /** Локация и глава сцены одной строкой; пусто у сцены без родителя. */
  context: string;
  isActive: boolean;
  readOnly: boolean;
  saving: boolean;
  dirty: boolean;
  saveStatus: 'clean' | 'dirty' | 'saving' | 'saved' | 'error';
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSaveNow: () => void;
  onEditScene: () => void;
  onBack: () => void;
  onActivate: () => void;
  tvView: TvViewSetting;
  tvViewBusy: boolean;
  onTvViewChange: (value: TvViewSetting) => void;
  /** Локальный режим перекрытий этого устройства (ТВ его не трогает). */
  occlusionMode: OcclusionMode;
  onToggleOcclusion: () => void;
}) {
  const { t } = useTranslation();
  const showSaveState = Boolean(scene) && !readOnly;
  const saveError = saveStatus === 'error';

  return (
    <header
      data-testid="gm-run-header"
      className="border-border bg-background flex min-h-14 flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b px-2 py-1.5 md:px-3"
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onBack}
        data-testid="gm-run-back"
        aria-label={t('scenes.runBackToTable')}
        className="shrink-0"
      >
        <ChevronLeft aria-hidden />
        {t('scenes.runBackToTable')}
      </Button>

      <div className="flex min-w-0 flex-1 items-center gap-2">
        <h1
          data-testid="gm-run-title"
          className="shrink-0 text-sm font-semibold"
        >
          {t('scenes.runTitle')}
        </h1>
        <span aria-hidden className="text-muted-foreground">
          ·
        </span>
        <div className="min-w-0 flex-1">
          <p
            data-testid="gm-run-scene-name"
            className={cn(
              'truncate text-sm font-semibold',
              !scene && 'text-muted-foreground font-normal',
            )}
          >
            {scene ? scene.name : t('scenes.loading')}
          </p>
          {context ? (
            <p
              data-testid="gm-run-context"
              className="text-muted-foreground hidden truncate text-[11px] sm:block"
            >
              {context}
            </p>
          ) : null}
        </div>
        {scene && !readOnly ? (
          isActive ? (
            <Badge
              variant="success"
              data-testid="gm-run-on-tv"
              className="hidden shrink-0 gap-1.5 sm:inline-flex"
            >
              <span
                aria-hidden
                className="bg-success h-1.5 w-1.5 shrink-0 rounded-full"
              />
              {t('scenes.onAirNamed', { name: scene.name })}
            </Badge>
          ) : (
            <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
              <Badge
                variant="warning"
                data-testid="gm-run-off-tv"
                className="gap-1.5"
              >
                <span
                  aria-hidden
                  className="border-warning h-1.5 w-1.5 shrink-0 rounded-full border"
                />
                {t('scenes.notOnAir')}
              </Badge>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onActivate}
                data-testid="gm-run-activate"
                className="px-2 text-xs"
              >
                <MonitorPlay aria-hidden className="h-3.5 w-3.5" />
                {t('scenes.showOnAir')}
              </Button>
            </div>
          )
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {scene && !readOnly ? (
          <span className="hidden items-center gap-1 md:inline-flex">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label={t('scenes.undo')}
              title={t('scenes.undo')}
              data-testid="gm-run-undo"
            >
              <Undo2 aria-hidden className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label={t('scenes.redo')}
              title={t('scenes.redo')}
              data-testid="gm-run-redo"
            >
              <Redo2 aria-hidden className="h-4 w-4" />
            </Button>
          </span>
        ) : null}

        {showSaveState ? (
          saveError ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onSaveNow}
              data-testid="gm-run-save-state"
              data-state="error"
              title={t('scenes.retry')}
              className="text-destructive-soft-foreground border-destructive/40 px-2 text-xs"
            >
              {t('scenes.saveFailed')} · {t('scenes.retry')}
            </Button>
          ) : (
            <span
              data-testid="gm-run-save-state"
              data-state={saving || dirty ? 'saving' : 'saved'}
              className={cn(
                'hidden rounded-full px-2 py-1 text-[11px] font-semibold sm:inline-flex',
                saving || dirty
                  ? 'bg-muted text-muted-foreground'
                  : 'bg-primary-soft text-primary-soft-foreground',
              )}
            >
              {saving || dirty ? t('scenes.saving') : t('scenes.saved')}
            </span>
          )
        ) : null}

        <GmRunTvStatus partyId={partyId} />

        {!readOnly ? (
          <div className="hidden items-center gap-1 md:flex">
            <Monitor
              aria-hidden
              className="text-muted-foreground hidden h-4 w-4 lg:block"
            />
            <Select
              value={tvView}
              onValueChange={(value) => onTvViewChange(value as TvViewSetting)}
              disabled={tvViewBusy}
            >
              <SelectTrigger
                className="h-8 w-[142px] text-xs"
                aria-label={t('scenes.runTvView')}
                data-testid="gm-run-tv-view"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">
                  {t('scenes.runTvViewAuto')}
                </SelectItem>
                <SelectItem value="flat">
                  {t('scenes.runTvViewFlat')}
                </SelectItem>
                <SelectItem value="skew">
                  {t('scenes.runTvViewSkew')}
                </SelectItem>
                <SelectItem value="diorama">
                  {t('scenes.runTvViewDiorama')}
                </SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant={occlusionMode === 'cinematic' ? 'secondary' : 'outline'}
              size="sm"
              onClick={onToggleOcclusion}
              aria-pressed={occlusionMode === 'cinematic'}
              aria-label={t('display.occlusionToggle')}
              title={t(
                occlusionMode === 'cinematic'
                  ? 'display.occlusionCinematicHint'
                  : 'display.occlusionTacticalHint',
              )}
              data-testid="gm-run-occlusion-toggle"
              // Подпись режима видна на широком десктопе; на планшете
              // остаётся иконка с title, чтобы шапка не переносилась.
              className="h-8 shrink-0 px-2 text-xs"
            >
              {occlusionMode === 'cinematic' ? (
                <EyeOff aria-hidden className="h-4 w-4" />
              ) : (
                <Eye aria-hidden className="h-4 w-4" />
              )}
              <span className="hidden xl:inline">
                {t(
                  occlusionMode === 'cinematic'
                    ? 'display.occlusionCinematic'
                    : 'display.occlusionTactical',
                )}
              </span>
            </Button>
          </div>
        ) : null}

        {scene && !readOnly ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onEditScene}
            data-testid="gm-run-edit-scene"
          >
            <Pencil aria-hidden />
            <span className="hidden md:inline">{t('scenes.runEditScene')}</span>
          </Button>
        ) : null}
      </div>
    </header>
  );
}
