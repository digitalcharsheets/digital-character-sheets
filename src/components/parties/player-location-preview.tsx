'use client';

import { useMemo } from 'react';

import { AlertTriangle } from 'lucide-react';

import { SceneSvg } from '@/components/scene/scene-svg';
import { useTableResource } from '@/components/tables/data/use-table-resource';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import { PARTY_TOPICS, partyEventsPath } from '@/lib/parties/shared';
import {
  buildLocationCompositeRecord,
  SCENE_PALETTE,
  toRenderModelFromRecord,
  type PlayerLocationSummaryView,
  type PlayerLocationView,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import { fitCanvasRect } from './location-map-geometry';
import { LocationMapEmpty } from './location-map-overlays';

/**
 * ─── LANDMARK: PLAYER LOCATION PREVIEW ────────────────────────────────────
 * Композитная карта локации в карточке игрока — тот же кадр 16:10 и тот же
 * `SceneSvg`, что у мастера (`LocationMap`), но из allowlist-эндпоинта
 * `/locations/visible/:id`: без токенов, HP, порталов и «В эфире». Детали
 * локации запрашиваются по карточке и обновляются общим опросом стола, так
 * что правка сцены мастером доезжает до превью без перезагрузки.
 *
 * Пустая локация не ходит в сеть: композит собирается из сводки, рисует
 * холст с сеткой и то же пустое состояние `LocationMapEmpty`, что у мастера.
 * Ошибка загрузки не ломает карточку: показывается значок, а кнопка
 * «Открыть» остаётся доступной (просмотрщик сам повторит запрос).
 */
export function PlayerLocationMapPreview({
  partyId,
  location,
}: {
  partyId: string;
  location: PlayerLocationSummaryView;
}) {
  const { t } = useTranslation();
  const empty = location.sceneCount === 0;
  const resource = useTableResource<{ location?: PlayerLocationView }>(
    `/api/parties/${partyId}/locations/visible/${encodeURIComponent(
      location.id,
    )}`,
    !empty,
    4000,
    {
      streamUrl: partyEventsPath(partyId),
      topics: [PARTY_TOPICS.scenes],
    },
  );
  const detail = resource.data?.location;

  const composite = useMemo(() => {
    if (!empty && !detail) return null;
    return buildLocationCompositeRecord(
      {
        id: location.id,
        name: location.name,
        cols: location.cols,
        rows: location.rows,
        grid: location.grid,
        background: location.background,
        scenes: empty ? [] : (detail?.scenes ?? []),
      },
      { includeTokens: false },
    );
  }, [detail, empty, location]);
  const model = useMemo(
    () => (composite ? toRenderModelFromRecord(composite) : null),
    [composite],
  );
  const failed = !empty && !detail && resource.failed;
  const state = failed ? 'failed' : model ? 'ready' : 'loading';
  // Кадр карточки 16:10; холст 48×32/72×48 вписывается по высоте, а
  // нестандартно широкий — по ширине (та же математика, что у мастера).
  const fitBox = fitCanvasRect(
    { cols: location.cols, rows: location.rows },
    { width: 16, height: 10 },
  );
  const fillWidth = fitBox.x < 0.001;
  const background =
    location.background === 'paper'
      ? SCENE_PALETTE.paperBase
      : location.background === 'none'
        ? undefined
        : SCENE_PALETTE.mapBase;

  return (
    <div
      data-testid="player-location-map"
      data-preview-state={state}
      data-empty={empty ? 'true' : undefined}
      className="absolute inset-0 flex items-center justify-center"
    >
      {failed ? (
        <div className="text-muted-foreground flex h-full w-full items-center justify-center">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <span className="sr-only">{t('scenes.thumbFailed')}</span>
        </div>
      ) : model ? (
        <div
          className={cn(
            'border-border relative overflow-hidden rounded-lg border',
            fillWidth ? 'h-auto w-full' : 'h-full w-auto',
          )}
          style={{
            aspectRatio: `${location.cols} / ${location.rows}`,
            backgroundColor: background,
          }}
        >
          <SceneSvg scene={model} />
          {empty ? <LocationMapEmpty /> : null}
        </div>
      ) : (
        <Skeleton className="h-full w-full rounded-none" />
      )}
    </div>
  );
}
