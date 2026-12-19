'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { Download } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ChoiceTile } from '@/components/ui/choice-tile';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useTranslation } from '@/context/language-context';
import type { TranslationKey } from '@/lib/i18n';
import {
  SCENE_CELL_PX,
  toRenderModelFromRecord,
  type SceneExportFormat,
  type SceneExportView,
  type SceneRecord,
} from '@/lib/scene';

import { DioramaSvg } from './diorama-svg';
import type {
  SceneExportEnv,
  SceneExportRequest,
  SceneExportResult,
} from './scene-export';
import { sceneMemberVitalsFromRoster } from './scene-member-vitals';
import type { SceneRosterEntry } from './scene-roster';
import { SceneSvg } from './scene-svg';
import {
  useSceneExport,
  type SceneExportPngBackground,
  type SceneExportPngScale,
} from './use-scene-export';

/**
 * ─── LANDMARK: SCENE EXPORT DIALOG ────────────────────────────────────────
 * Диалог экспорта текущего вида сцены (G5.2): flat/skew/диорама, SVG или PNG
 * (1×/2×, фон сцены или прозрачный). Пока диалог открыт, выбранный вид
 * рендерится в скрытый контейнер теми же `SceneSvg`/`DioramaSvg` с полным
 * кадром редактора; кнопка «Экспортировать» сериализует именно этот DOM-SVG
 * через `exportScene` (`@/components/scene/scene-export`), поэтому подписи,
 * фактуры, HP и стопка токенов совпадают с экраном. Модель — из записи сцены
 * с ростером (`toRenderModelFromRecord`), скрытые GM-токены вырезает
 * standalone-сборщик. Ничего не уходит на сервер; файл скачивается локально.
 */
const VIEW_TILES: ReadonlyArray<{
  value: SceneExportView;
  label: TranslationKey;
}> = [
  { value: 'flat', label: 'scenes.exportViewFlat' },
  { value: 'skew', label: 'scenes.exportViewSkew' },
  { value: 'diorama', label: 'scenes.exportViewDiorama' },
];

const FORMAT_TILES: ReadonlyArray<{
  value: SceneExportFormat;
  label: TranslationKey;
  description: TranslationKey;
}> = [
  {
    value: 'svg',
    label: 'scenes.exportFormatSvg',
    description: 'scenes.exportFormatSvgDesc',
  },
  {
    value: 'png',
    label: 'scenes.exportFormatPng',
    description: 'scenes.exportFormatPngDesc',
  },
];

const SCALE_TILES: ReadonlyArray<{
  value: SceneExportPngScale;
  label: TranslationKey;
}> = [
  { value: 1, label: 'scenes.exportScale1' },
  { value: 2, label: 'scenes.exportScale2' },
];

const BACKGROUND_TILES: ReadonlyArray<{
  value: SceneExportPngBackground;
  label: TranslationKey;
}> = [
  { value: 'scene', label: 'scenes.exportBgScene' },
  { value: 'transparent', label: 'scenes.exportBgTransparent' },
];

export interface SceneExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scene: SceneRecord;
  /** Ростер стола: живые HP связанных листов и цвета PC-токенов. */
  roster: readonly SceneRosterEntry[];
  memberColors?: Readonly<Record<string, string>>;
  /** Вид по умолчанию — текущий вид редактора (он всегда плоский). */
  defaultView?: SceneExportView;
  /** Подмена скачивания/браузерных API в jsdom-тестах. */
  exporter?: (request: SceneExportRequest) => Promise<SceneExportResult>;
  env?: SceneExportEnv;
}

export function SceneExportDialog({
  open,
  onOpenChange,
  scene,
  roster,
  memberColors,
  defaultView = 'flat',
  exporter,
  env,
}: SceneExportDialogProps) {
  const { t } = useTranslation();
  const [view, setView] = useState<SceneExportView>(defaultView);
  const [format, setFormat] = useState<SceneExportFormat>('svg');
  const [scale, setScale] = useState<SceneExportPngScale>(2);
  const [background, setBackground] =
    useState<SceneExportPngBackground>('scene');
  const renderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setView(defaultView);
    setFormat('svg');
    setScale(2);
    setBackground('scene');
  }, [defaultView, open]);

  const memberVitals = useMemo(
    () => sceneMemberVitalsFromRoster(roster),
    [roster],
  );
  const model = useMemo(
    () => toRenderModelFromRecord(scene, memberColors, memberVitals),
    [memberColors, memberVitals, scene],
  );
  const { busy, run, cancel } = useSceneExport({
    model,
    renderRef,
    exporter,
    env,
  });

  const handleOpenChange = (next: boolean) => {
    if (!next) cancel();
    onOpenChange(next);
  };

  const handleRun = async () => {
    const result = await run({ view, format, scale, background });
    if (result) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent data-testid="scene-export-dialog" className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('scenes.exportTitle')}</DialogTitle>
          <DialogDescription>{t('scenes.exportDescription')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <p id="scene-export-view-label" className="text-sm font-medium">
              {t('scenes.exportViewLabel')}
            </p>
            <div
              role="group"
              aria-labelledby="scene-export-view-label"
              className="grid grid-cols-3 gap-2"
              data-testid="scene-export-views"
            >
              {VIEW_TILES.map((item) => (
                <ChoiceTile
                  key={item.value}
                  title={t(item.label)}
                  selected={view === item.value}
                  onClick={() => setView(item.value)}
                  testId={`scene-export-view-${item.value}`}
                  className="p-2.5"
                />
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <p id="scene-export-format-label" className="text-sm font-medium">
              {t('scenes.exportFormatLabel')}
            </p>
            <div
              role="group"
              aria-labelledby="scene-export-format-label"
              className="grid grid-cols-2 gap-2"
              data-testid="scene-export-formats"
            >
              {FORMAT_TILES.map((item) => (
                <ChoiceTile
                  key={item.value}
                  title={t(item.label)}
                  description={t(item.description)}
                  selected={format === item.value}
                  onClick={() => setFormat(item.value)}
                  testId={`scene-export-format-${item.value}`}
                  className="p-2.5"
                />
              ))}
            </div>
          </div>
          {format === 'png' ? (
            <>
              <div className="space-y-1.5">
                <p
                  id="scene-export-scale-label"
                  className="text-sm font-medium"
                >
                  {t('scenes.exportScaleLabel')}
                </p>
                <div
                  role="group"
                  aria-labelledby="scene-export-scale-label"
                  className="grid grid-cols-2 gap-2"
                  data-testid="scene-export-scales"
                >
                  {SCALE_TILES.map((item) => (
                    <ChoiceTile
                      key={item.value}
                      title={t(item.label)}
                      selected={scale === item.value}
                      onClick={() => setScale(item.value)}
                      testId={`scene-export-scale-${item.value}`}
                      className="p-2.5"
                    />
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <p id="scene-export-bg-label" className="text-sm font-medium">
                  {t('scenes.exportBgLabel')}
                </p>
                <div
                  role="group"
                  aria-labelledby="scene-export-bg-label"
                  className="grid grid-cols-2 gap-2"
                  data-testid="scene-export-backgrounds"
                >
                  {BACKGROUND_TILES.map((item) => (
                    <ChoiceTile
                      key={item.value}
                      title={t(item.label)}
                      selected={background === item.value}
                      onClick={() => setBackground(item.value)}
                      testId={`scene-export-bg-${item.value}`}
                      className="p-2.5"
                    />
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            disabled={busy}
            onClick={() => void handleRun()}
            data-testid="scene-export-run"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            {busy ? t('scenes.exportRunning') : t('scenes.exportRun')}
          </Button>
        </DialogFooter>
        {/* Скрытый рендер вне потока диалога: тот же вид и полный кадр, что у
            редактора; именно его DOM-SVG уходит в standalone-сборщик. */}
        <div
          ref={renderRef}
          aria-hidden="true"
          data-testid="scene-export-render"
          style={{
            position: 'fixed',
            left: -10000,
            top: 0,
            width: model.grid.cols * SCENE_CELL_PX,
            height: model.grid.rows * SCENE_CELL_PX,
            pointerEvents: 'none',
          }}
        >
          {view === 'diorama' ? (
            <DioramaSvg scene={model} />
          ) : (
            <SceneSvg scene={model} view={view === 'skew' ? 'skew' : 'flat'} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
