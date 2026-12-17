'use client';

import { useCallback, useMemo, useState } from 'react';

import { SceneViewer } from '@/components/scene/scene-viewer';
import { useOcclusionMode } from '@/components/scene/use-occlusion-mode';
import { useTableResource } from '@/components/tables/data/use-table-resource';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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

  const list = useTableResource<PlayerSceneList>(
    `/api/parties/${partyId}/scenes/visible`,
    true,
    4000,
  );
  const scenes = list.data?.scenes ?? null;

  const viewerResource = useTableResource<{ scene?: DisplaySceneView }>(
    viewerId
      ? `/api/parties/${partyId}/scenes/visible/${encodeURIComponent(viewerId)}`
      : `/api/parties/${partyId}/scenes/visible`,
    viewerId !== null,
    4000,
  );
  const viewerView = viewerResource.data?.scene ?? null;
  const viewerSummary = viewerId
    ? (scenes?.find((scene) => scene.id === viewerId) ?? null)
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
  if (scenes.length === 0) {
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
      <ScenesGallery
        partyId={partyId}
        scenes={scenes}
        activeSceneId={list.data?.activeSceneId ?? null}
        readOnly
        audience="player"
        onOpen={setViewerId}
      />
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
