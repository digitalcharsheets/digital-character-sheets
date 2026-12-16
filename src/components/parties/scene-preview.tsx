'use client';

import { useEffect, useRef, useState } from 'react';

import { AlertTriangle } from 'lucide-react';

import { fetchScenePreview } from '@/components/scene/scene-client';
import { SceneSvg } from '@/components/scene/scene-svg';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import {
  toDisplaySceneView,
  type DisplaySceneView,
} from '@/lib/parties/shared';
import { toRenderModelFromDisplayScene, type SceneRecord } from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SCENE PREVIEW ──────────────────────────────────────────────
 * Ленивое превью сцены для карточки витрины, карты локации и списка обзора.
 * Один компонент на все три места: источник зависит от роли (мастер видит
 * сцену целиком, игрок — allowlist-вид), а обзор локации просит `hideTokens`:
 * карта нужна мастеру для навигации, токены остаются в сцене и на ТВ.
 *
 * Запрос ленивый: карточка локации в библиотеке появляется в кадре не
 * сразу, а сцен в локации может быть два десятка. `rev` в зависимостях
 * перезапрашивает превью после сохранения сцены в редакторе.
 */
export function ScenePreview({
  partyId,
  sceneId,
  rev = 0,
  audience = 'gm',
  hideTokens = false,
  className,
}: {
  partyId: string;
  sceneId: string;
  /** Версия сцены: меняется после сохранения в редакторе. */
  rev?: number;
  /** Чьё превью: у игрока отдельный allowlist-эндпоинт. */
  audience?: 'gm' | 'player';
  /** Не рисовать токены (карта локации и обзор). */
  hideTokens?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [preview, setPreview] = useState<DisplaySceneView | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    const load = async () => {
      try {
        const raw = await fetchScenePreview(partyId, sceneId, audience);
        // Мастер получает запись сцены (у неё есть `v`), а форма для
        // рендера — общая display-форма. Обзор локации токены не рисует.
        const next = (
          'v' in raw ? toDisplaySceneView(raw as unknown as SceneRecord) : raw
        ) as DisplaySceneView;
        if (!cancelled) {
          setPreview(hideTokens ? { ...next, tokens: [] } : next);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    };

    const target = containerRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') {
      void load();
      return () => {
        cancelled = true;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void load();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(target);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [audience, hideTokens, partyId, rev, sceneId]);

  const state = failed ? 'failed' : preview ? 'ready' : 'loading';
  return (
    <div
      ref={containerRef}
      data-testid="scene-preview"
      data-preview-state={state}
      className={cn('h-full w-full', className)}
    >
      {failed ? (
        <div className="text-muted-foreground flex h-full w-full items-center justify-center">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <span className="sr-only">{t('scenes.thumbFailed')}</span>
        </div>
      ) : preview ? (
        <SceneSvg scene={toRenderModelFromDisplayScene(preview)} />
      ) : (
        <Skeleton className="h-full w-full rounded-none" />
      )}
    </div>
  );
}
