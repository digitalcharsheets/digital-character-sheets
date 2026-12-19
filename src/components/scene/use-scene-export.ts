'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { TranslationKey } from '@/lib/i18n';
import {
  isSceneExportAbort,
  SceneExportError,
  type SceneExportFormat,
  type SceneExportView,
  type SceneRenderModel,
} from '@/lib/scene';

import {
  exportScene,
  type SceneExportEnv,
  type SceneExportRequest,
  type SceneExportResult,
} from './scene-export';

/**
 * ─── LANDMARK: SCENE EXPORT DIALOG STATE ──────────────────────────────────
 * Состояние диалога экспорта (G5.2): запуск скачивания, отмена и тосты по
 * машинному коду `SceneExportError`. Сам экспорт (`exportScene`) не знает про
 * i18n; здесь код ошибки переводится в ключ словаря, а отмена
 * (`isSceneExportAbort`/код `aborted`) показывается информационным тостом, а
 * не ошибкой. `exporter`/`env` подменяются в jsdom-тестах: кнопка диалога
 * остаётся тем же путём, что и в браузере.
 */

export type SceneExportPngScale = 1 | 2;
export type SceneExportPngBackground = 'scene' | 'transparent';

export interface SceneExportDialogOptions {
  view: SceneExportView;
  format: SceneExportFormat;
  scale: SceneExportPngScale;
  background: SceneExportPngBackground;
}

function errorCode(error: unknown): string | null {
  if (error instanceof SceneExportError) return error.code;
  if (
    error !== null &&
    typeof error === 'object' &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code;
  }
  return null;
}

/** Ключ тоста для ошибки экспорта: по `SceneExportError.code`, иначе общий. */
export function sceneExportErrorKey(error: unknown): TranslationKey {
  switch (errorCode(error)) {
    case 'aborted':
      return 'scenes.exportAborted';
    case 'dom-unavailable':
      return 'scenes.exportBrowserOnly';
    case 'rasterize-failed':
    case 'canvas-unavailable':
    case 'encode-failed':
      return 'scenes.exportRasterFailed';
    case 'download-failed':
      return 'scenes.exportDownloadFailed';
    default:
      return 'scenes.exportFailed';
  }
}

export interface UseSceneExportOptions {
  /** Модель рендера выбранного вида (с токенами/HP; скрытые вырежет builder). */
  model: SceneRenderModel;
  /** Скрытый контейнер с актуальным `SceneSvg`/`DioramaSvg`. */
  renderRef: RefObject<HTMLElement | null>;
  /** Подмена скачивания в тестах; по умолчанию — реальный `exportScene`. */
  exporter?: (request: SceneExportRequest) => Promise<SceneExportResult>;
  /** Подмена браузерных API для PNG/скачивания (jsdom). */
  env?: SceneExportEnv;
}

export function useSceneExport({
  model,
  renderRef,
  exporter = exportScene,
  env,
}: UseSceneExportOptions) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      abortRef.current = null;
    },
    [],
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const run = useCallback(
    async (
      options: SceneExportDialogOptions,
    ): Promise<SceneExportResult | null> => {
      if (busy) return null;
      const svg = renderRef.current?.querySelector('svg');
      if (!svg) {
        toast({ variant: 'destructive', title: t('scenes.exportFailed') });
        return null;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);
      try {
        const result = await exporter({
          scene: model,
          view: options.view,
          format: options.format,
          svg,
          png: {
            scale: options.scale,
            background: options.background,
          },
          env,
          signal: controller.signal,
        });
        toast({ title: t('scenes.exportDone', { filename: result.filename }) });
        return result;
      } catch (error) {
        if (isSceneExportAbort(error)) {
          toast({ title: t('scenes.exportAborted') });
        } else {
          toast({
            variant: 'destructive',
            title: t(sceneExportErrorKey(error)),
          });
        }
        return null;
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setBusy(false);
      }
    },
    [busy, env, exporter, model, renderRef, t, toast],
  );

  return { busy, run, cancel };
}
