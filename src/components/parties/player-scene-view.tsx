'use client';

import { useCallback, useMemo, useState } from 'react';

import { SceneViewer } from '@/components/scene/scene-viewer';
import { useOcclusionMode } from '@/components/scene/use-occlusion-mode';
import { useTableResource } from '@/components/tables/data/use-table-resource';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import {
  toPlayerSceneRecord,
  type DisplaySceneView,
} from '@/lib/parties/shared';
import {
  toRenderModelFromDisplayScene,
  type PlayerSceneList,
} from '@/lib/scene';

import { DisplayLinkBox } from './display-link-box';
import { PlayerLocationViewer } from './player-location-viewer';
import { ScenesGallery } from './scenes-gallery';

/**
 * ─── LANDMARK: PLAYER SCENES ──────────────────────────────────────────────
 * Вкладка «Сцены» глазами игрока: та же витрина, что у мастера (превью,
 * папки, счётчики, «на экране»), но только сцены, которые мастер открыл
 * (`visibleToPlayers`), и только read-only. Редактора и режима правки здесь
 * нет: карточка открывает полноэкранный просмотрщик, как у мастера.
 *
 * Список и открытая сцена приходят из `/api/parties/:id/scenes/visible*` —
 * сервер уже вырезал скрытые токены и HP без `showHp`, поэтому компонент
 * ничего не фильтрует сам и не считает скрытых объектов.
 *
 * Оба ресурса идут через общий опрос стола (4 с, пауза в фоне, ETag): мастер
 * включает видимость сцены или выпускает/отзывает ссылку во время игры, и
 * игрок видит это без перезагрузки вкладки.
 *
 * Блок «Экран стола» — тот же `DisplayLinkBox`, что у мастера: роль игрока
 * убирает выпуск/перевыпуск/отзыв, но оставляет открытие и копирование,
 * чтобы у обеих сторон был один и тот же контрол.
 *
 * «На экране» помечает активную сцену ТВ, но просмотр от неё не зависит:
 * игрок открывает ту локацию, которую хочет посмотреть, как раздатку.
 */
export function PlayerSceneView({ partyId }: { partyId: string }) {
  const { t } = useTranslation();
  // Тот же локальный режим устройства, что у ТВ и редактора: у игрока
  // переключателя нет, по умолчанию тактический.
  const { mode: occlusionMode } = useOcclusionMode();
  // Сцена, открытая в просмотрщике. Отдельно от `activeSceneId`: бейдж
  // «на экране» показывает ТВ, а не выбор игрока.
  const [viewerId, setViewerId] = useState<string | null>(null);
  // Открытая локация (композитная карта); отдельно от сцены: клик по области
  // сцены закрывает локацию и открывает сцену.
  const [locationViewerId, setLocationViewerId] = useState<string | null>(null);

  const list = useTableResource<PlayerSceneList>(
    `/api/parties/${partyId}/scenes/visible`,
    true,
    4000,
  );
  const scenes = list.data?.scenes ?? null;
  const locations = list.data?.locations ?? [];

  const viewerResource = useTableResource<{ scene?: DisplaySceneView }>(
    viewerId
      ? `/api/parties/${partyId}/scenes/visible/${encodeURIComponent(viewerId)}`
      : `/api/parties/${partyId}/scenes/visible`,
    viewerId !== null,
    4000,
  );
  const viewerView = viewerResource.data?.scene ?? null;
  // Сцена из открытой локации могла не попасть в список (её собственный флаг
  // скрыт): просмотрщику достаточно пустых дат, остальное — в allowlist-виде.
  const viewerSummary = viewerId
    ? (scenes?.find((scene) => scene.id === viewerId) ?? {
        createdAt: '',
        updatedAt: '',
      })
    : null;
  // Просмотрщик типизирован записью сцены (внутри та же карта, что у
  // мастера), а игрок получает allowlist-вид: собираем запись из вида и
  // строки списка. Цвет PC и HP-кольца в запись не входят — их несёт
  // render-модель allowlist-вида, которую SceneViewer отдаёт в канвас.
  // Если мастер снял видимость, опрос вернёт 404 — просмотр закрывается, а не
  // показывает устаревшую карту.
  const viewerScene =
    viewerView && viewerSummary && !viewerResource.failed
      ? toPlayerSceneRecord(viewerView, viewerSummary)
      : null;
  // Модель мемоизируется по ссылке вида: опрос списка раз в 4 с не должен
  // пересобирать карту, пока allowlist-вид не изменился.
  const viewerRenderModel = useMemo(
    () => (viewerView ? toRenderModelFromDisplayScene(viewerView) : null),
    [viewerView],
  );

  // Стабильный колбэк: просмотрщик держит на нём эффект фокуса, а опрос
  // списка перерисовывает родителя каждые 4 с.
  const closeViewer = useCallback(() => setViewerId(null), []);

  if (list.failed && scenes === null) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex items-center gap-3">
          {t('scenes.loadError')}
          <Button size="sm" variant="outline" onClick={list.reload}>
            {t('scenes.retry')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (scenes === null) {
    return (
      <div className="space-y-3" data-testid="player-scenes-loading">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="aspect-[3/2] w-full" />
      </div>
    );
  }

  // Экран стола зависит от ссылки, а не от наличия публичных сцен: если
  // мастер открыл ТВ, но сцен игрокам не показывал — ссылка всё равно нужна.
  const activeLocation = locationViewerId
    ? (locations.find((location) => location.id === locationViewerId) ?? null)
    : null;

  if (scenes.length === 0 && locations.length === 0) {
    return (
      <div className="space-y-3" data-testid="player-scenes">
        <DisplayLinkBox partyId={partyId} audience="player" />
        <Alert data-testid="player-scenes-empty">
          <AlertDescription>
            {t('scenes.playerEmpty')} {t('scenes.playerEmptyHint')}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="player-scenes">
      <DisplayLinkBox partyId={partyId} audience="player" />
      {locations.length > 0 ? (
        <section className="space-y-2" data-testid="player-locations">
          <div>
            <h2 className="text-sm font-semibold">{t('scenes.locations')}</h2>
            <p className="text-muted-foreground text-xs">
              {t('scenes.playerLocationsHint')}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {locations.map((location) => (
              <Card key={location.id} data-testid="player-location-card">
                <CardContent className="flex h-full flex-col gap-2 p-4">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold">
                      {location.name}
                    </h3>
                    <p className="text-muted-foreground text-11px mt-0.5">
                      {t('scenes.locationMeta', {
                        scenes: location.sceneCount,
                        cols: location.cols,
                        rows: location.rows,
                      })}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-auto min-w-0 text-xs"
                    onClick={() => setLocationViewerId(location.id)}
                    aria-label={t('scenes.openLocationNamed', {
                      name: location.name,
                    })}
                    data-testid="player-location-open"
                  >
                    {t('scenes.openLocation')}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      ) : null}
      {scenes.length > 0 ? (
        <ScenesGallery
          partyId={partyId}
          scenes={scenes}
          activeSceneId={list.data?.activeSceneId ?? null}
          readOnly
          audience="player"
          onOpen={setViewerId}
        />
      ) : null}
      {activeLocation ? (
        <PlayerLocationViewer
          partyId={partyId}
          locationId={activeLocation.id}
          title={activeLocation.name}
          onClose={() => setLocationViewerId(null)}
          onOpenScene={(sceneId) => {
            setLocationViewerId(null);
            setViewerId(sceneId);
          }}
        />
      ) : null}
      {viewerScene ? (
        <SceneViewer
          scene={viewerScene}
          renderModel={viewerRenderModel ?? undefined}
          occlusionMode={occlusionMode}
          onClose={closeViewer}
        />
      ) : null}
    </div>
  );
}
