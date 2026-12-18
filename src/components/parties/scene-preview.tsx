'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { AlertTriangle } from 'lucide-react';

import { fetchScenePreview } from '@/components/scene/scene-client';
import { useSceneMemberColors } from '@/components/scene/scene-member-colors';
import { useSceneMemberVitals } from '@/components/scene/scene-member-vitals';
import { SceneSvg } from '@/components/scene/scene-svg';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import type { DisplaySceneView } from '@/lib/parties/shared';
import {
  toRenderModelFromDisplayScene,
  toRenderModelFromRecord,
  type SceneRecord,
  type SceneRenderModel,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SCENE PREVIEW ──────────────────────────────────────────────
 * Ленивое превью сцены для карточки витрины, карты локации и списка обзора.
 * Один компонент на все три места, но источник и адаптер рендера зависят от
 * роли:
 *
 *   • мастер (`audience='gm'`) получает запись сцены и собирает модель тем же
 *     `toRenderModelFromRecord`, что редактор и ТВ: сохраняются `visible`
 *     (скрытые токены), `manualVitals` и цвет PC по `memberColors` из
 *     контекста; связанные с листом токены получают живой HP из ростера
 *     (`memberVitals`), а при недоступном листе — ручные виталии;
 *   • игрок (`audience='player'`) получает allowlist-вид, где цвет PC и
 *     HP-кольца уже посчитаны сервером; GM-цвета и GM-виталии контекста сюда
 *     не попадают.
 *
 * Запрос ленивый: карточка локации в библиотеке появляется в кадре не
 * сразу, а сцен в локации может быть два десятка. `rev` — ключ обновления
 * (`rev` мастера или `updatedAt` витрины игрока): его смена перезапрашивает
 * превью после сохранения сцены в редакторе.
 */
type PreviewData =
  | { sceneId: string; audience: 'gm'; record: SceneRecord }
  | { sceneId: string; audience: 'player'; view: DisplaySceneView };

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
  /**
   * Ключ обновления превью: у мастера — `rev`, у игрока — `updatedAt`
   * (в `PlayerSceneSummaryView` ревизии нет). Любое изменение ключа
   * перезапрашивает данные.
   */
  rev?: number | string;
  /** Чьё превью: у игрока отдельный allowlist-эндпоинт. */
  audience?: 'gm' | 'player';
  /** Не рисовать токены (карта локации и обзор). */
  hideTokens?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const memberColors = useSceneMemberColors();
  const memberVitals = useSceneMemberVitals();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    const load = async () => {
      try {
        const raw = await fetchScenePreview(partyId, sceneId, audience);
        if (cancelled) return;
        if (audience === 'gm') {
          setPreview({
            sceneId,
            audience: 'gm',
            // GM-эндпоинт отдаёт запись сцены целиком.
            record: raw as unknown as SceneRecord,
          });
        } else {
          setPreview({
            sceneId,
            audience: 'player',
            view: raw as unknown as DisplaySceneView,
          });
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

  // Пока новое превью не пришло, не показываем чужую сцену/роль.
  const current =
    preview && preview.sceneId === sceneId && preview.audience === audience
      ? preview
      : null;

  // Модель стабильна по ссылке, пока превью, скрытие токенов, цвета и HP
  // участников не изменились: иначе мемоизированный `SceneSvg` пересобирал
  // бы карту на каждом ререндере родителя (например, при обновлении списка).
  const model = useMemo<SceneRenderModel | null>(() => {
    if (!current) return null;
    const next =
      current.audience === 'gm'
        ? toRenderModelFromRecord(current.record, memberColors, memberVitals)
        : toRenderModelFromDisplayScene(current.view);
    return hideTokens ? { ...next, tokens: [] } : next;
  }, [current, hideTokens, memberColors, memberVitals]);
  const state = failed ? 'failed' : model ? 'ready' : 'loading';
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
      ) : model ? (
        <SceneSvg scene={model} fit="content" />
      ) : (
        <Skeleton className="h-full w-full rounded-none" />
      )}
    </div>
  );
}
