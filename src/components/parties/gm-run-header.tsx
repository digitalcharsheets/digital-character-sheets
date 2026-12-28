'use client';

import {
  Check,
  ChevronLeft,
  Eye,
  EyeOff,
  Monitor,
  PanelRight,
  Pencil,
  Redo2,
  Undo2,
} from 'lucide-react';

import type { OcclusionMode } from '@/components/scene/use-occlusion-mode';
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
 * Верхняя полоса ведения: «Ведение», текущая сцена с локацией/главой, статус
 * ТВ, состояние автосохранения, undo/redo состояния токенов и два явных
 * выхода — «Редактировать сцену» (в overlay редактора) и «Назад» (к
 * предыдущему месту истории; обычно это стол с той же вкладкой и слоем
 * сцены, холодный вход ведёт в обзор стола). На телефоне остаются только
 * название, статус ТВ и возврат: экран там read-only.
 *
 * Бейдж в шапке — тумблер эфира текущей сцены: зелёный «В эфире» и серый
 * «Не в эфире». Клик включает сцену на ТВ или снимает её (тогда ТВ показывает
 * заглушку); отдельной кнопки в панели инициативы нет. Причина неактивной
 * ссылки ТВ видна в `title` бейджа.
 */
export function GmRunHeader({
  partyId,
  scene,
  context,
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
  onDone,
  mode = 'run',
  onModeChange,
  tvView,
  tvViewBusy,
  onTvViewChange,
  occlusionMode,
  onToggleOcclusion,
  panelOpen,
  onTogglePanel,
  panelLabel,
  panelPanelTestId,
  panelControlsId,
  activeSceneId,
  onToggleActive,
}: {
  partyId: string;
  scene: SceneRecord | null;
  /** Локация и глава сцены одной строкой; пусто у сцены без родителя. */
  context: string;
  readOnly: boolean;
  saving: boolean;
  dirty: boolean;
  saveStatus: 'clean' | 'dirty' | 'saving' | 'saved' | 'error';
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSaveNow: () => void;
  onEditScene?: () => void;
  onBack: () => void;
  /** Редактирование: «Готово» возвращает к обзору локации/снимает выбор. */
  onDone?: () => void;
  tvView: TvViewSetting;
  tvViewBusy: boolean;
  onTvViewChange: (value: TvViewSetting) => void;
  /** Локальный режим перекрытий этого устройства (ТВ его не трогает). */
  occlusionMode: OcclusionMode;
  onToggleOcclusion: () => void;
  /** Панель токенов на планшете: состояние и переключатель (на десктопе нет). */
  panelOpen?: boolean;
  onTogglePanel?: () => void;
  /** Активная сцена стола: бейдж-тумблер сравнивает её с текущей. */
  activeSceneId?: string | null;
  /** Клик по бейджу: включить текущую сцену в эфир или снять её. */
  onToggleActive?: () => void;
  /** Режим мастерской; при `onModeChange` в шапке появляется переключатель. */
  mode?: 'run' | 'edit';
  onModeChange?: (mode: 'run' | 'edit') => void;
  /** Подпись/идентификаторы панели для режима редактирования. */
  panelLabel?: string;
  panelPanelTestId?: string;
  panelControlsId?: string;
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
      {onDone ? (
        <Button
          type="button"
          size="sm"
          onClick={onDone}
          data-testid="gm-workspace-done"
          className="shrink-0"
        >
          <Check aria-hidden />
          {t('scenes.closeEditor')}
        </Button>
      ) : null}

      <div className="flex min-w-0 flex-1 items-center gap-2">
        <h1
          data-testid="gm-run-title"
          className="shrink-0 text-sm font-semibold"
        >
          {mode === 'edit' ? t('scenes.runEditScene') : t('scenes.runTitle')}
        </h1>
        <span aria-hidden className="text-muted-foreground">
          ·
        </span>
        <div className="min-w-0 flex-1">
          <p
            data-testid="gm-run-scene-name"
            title={scene ? scene.name : t('scenes.loading')}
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
              title={context}
              className="text-muted-foreground text-11px hidden truncate sm:block"
            >
              {context}
            </p>
          ) : null}
        </div>
      </div>

      {onModeChange && !readOnly ? (
        <div
          role="group"
          aria-label={t('scenes.title')}
          className="border-border bg-muted/40 inline-flex shrink-0 items-center rounded-md border p-0.5"
        >
          {(['run', 'edit'] as const).map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={mode === value ? 'secondary' : 'ghost'}
              aria-pressed={mode === value}
              onClick={() => onModeChange(value)}
              data-testid={`gm-workspace-mode-${value}`}
              className="px-2 text-xs"
            >
              {t(value === 'edit' ? 'scenes.runEditScene' : 'scenes.runTitle')}
            </Button>
          ))}
        </div>
      ) : null}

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

        {mode === 'edit' && !readOnly ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onSaveNow}
            data-testid="scene-editor-save"
            className="px-2 text-xs"
          >
            {t('common.save')}
          </Button>
        ) : null}

        {showSaveState ? (
          saveError ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onSaveNow}
              data-testid={
                mode === 'edit' ? 'scene-save-state' : 'gm-run-save-state'
              }
              data-state="error"
              title={t('scenes.retry')}
              className="text-destructive-soft-foreground border-destructive/40 px-2 text-xs"
            >
              {t('scenes.saveFailed')} · {t('scenes.retry')}
            </Button>
          ) : (
            <span
              data-testid={
                mode === 'edit' ? 'scene-save-state' : 'gm-run-save-state'
              }
              data-state={
                saveStatus === 'dirty'
                  ? 'dirty'
                  : saving || saveStatus === 'saving'
                    ? 'saving'
                    : 'saved'
              }
              className={cn(
                'text-11px hidden rounded-full px-2 py-1 font-semibold sm:inline-flex',
                saving || dirty
                  ? 'bg-muted text-muted-foreground'
                  : 'bg-primary-soft text-primary-soft-foreground',
              )}
            >
              {saveStatus === 'dirty'
                ? t('scenes.dirty')
                : saving || saveStatus === 'saving'
                  ? t('scenes.saving')
                  : t('scenes.saved')}
            </span>
          )
        ) : null}

        <GmRunTvStatus
          partyId={partyId}
          active={Boolean(scene && activeSceneId === scene.id)}
          sceneName={scene?.name ?? null}
          onToggleActive={readOnly ? undefined : onToggleActive}
        />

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

        {onTogglePanel ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onTogglePanel}
            aria-expanded={panelOpen ?? false}
            aria-controls={panelControlsId ?? 'gm-run-token-panel'}
            aria-label={panelLabel ?? t('scenes.runPanelToggle')}
            title={panelLabel ?? t('scenes.runPanelToggle')}
            data-testid={panelPanelTestId ?? 'gm-run-panel-toggle'}
            className="shrink-0"
          >
            <PanelRight aria-hidden />
            <span className="hidden xl:inline">
              {panelLabel ?? t('scenes.runPanelToggle')}
            </span>
          </Button>
        ) : null}

        {scene && !readOnly && onEditScene && !onModeChange ? (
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
