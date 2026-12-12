'use client';

import { useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import { usePartyResource } from '@/hooks/use-party-resource';
import type {
  PlayerSceneSummaryView,
  SceneBackground,
  SceneGrid,
} from '@/lib/parties/scene-types';
import type { DisplaySceneView } from '@/lib/parties/types';

import { DisplayLinkBox } from './display-link-box';
import { SceneSvg } from './scene-svg';

/**
 * ─── LANDMARK: PLAYER SCENES ──────────────────────────────────────────────
 * Вкладка «Сцены» глазами игрока: только сцены, которые мастер открыл
 * (`visibleToPlayers`), и только read-only. Список и карта приходят из
 * `/api/parties/:id/scenes/visible*` — сервер уже вырезал скрытые токены и
 * HP без `showHp`, поэтому компонент не фильтрует ничего сам.
 *
 * Оба ресурса идут через общий опрос стола (4 с, пауза в фоне, ETag): мастер
 * включает видимость сцены или выпускает/отзывает ссылку во время игры, и
 * игрок видит это без перезагрузки вкладки.
 *
 * Блок «Экран стола» — тот же `DisplayLinkBox`, что у мастера: роль игрока
 * убирает выпуск/перевыпуск/отзыв, но оставляет открытие и копирование,
 * чтобы у обеих сторон был один и тот же контрол.
 *
 * Активная сцена ТВ-экрана здесь не управляет показом: игрок открывает ту
 * локацию, которую хочет посмотреть, как раздатку.
 */
export function PlayerSceneView({ partyId }: { partyId: string }) {
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const list = usePartyResource<{ scenes?: PlayerSceneSummaryView[] }>(
    `/api/parties/${partyId}/scenes/visible`,
    true,
    4000,
  );
  const scenes = list.data?.scenes ?? null;
  // Пока игрок не выбрал сцену сам, показываем первую открытую. Отдельного
  // состояния «первая» не держим: список обновляется опросом, и сцена может
  // пропасть, если мастер снял видимость.
  const activeId = selectedId ?? scenes?.[0]?.id ?? null;
  const sceneResource = usePartyResource<{ scene?: DisplaySceneView }>(
    activeId
      ? `/api/parties/${partyId}/scenes/visible/${encodeURIComponent(activeId)}`
      : `/api/parties/${partyId}/scenes/visible`,
    Boolean(activeId),
    4000,
  );
  const scene = sceneResource.data?.scene ?? null;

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

  const selected = scenes.find((item) => item.id === activeId) ?? scenes[0];
  const grid: SceneGrid | null = scene?.grid ?? selected?.grid ?? null;
  const background: SceneBackground = scene?.background ?? 'stone-dark';
  const loading = sceneResource.loading && !scene;

  return (
    <div className="space-y-3" data-testid="player-scenes">
      <DisplayLinkBox partyId={partyId} audience="player" />
      <div
        role="listbox"
        aria-label={t('parties.tabsScenes')}
        className="flex flex-wrap gap-1.5"
      >
        {scenes.map((item) => (
          <Button
            key={item.id}
            type="button"
            role="option"
            aria-selected={item.id === activeId}
            variant={item.id === activeId ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setSelectedId(item.id)}
          >
            {item.name}
          </Button>
        ))}
      </div>

      <div className="border-border bg-card relative rounded-lg border p-2">
        {loading ? (
          <div className="flex aspect-[3/2] items-center justify-center">
            <Skeleton className="h-full w-full" />
          </div>
        ) : scene && grid && !sceneResource.failed ? (
          <div
            className="w-full"
            style={{ aspectRatio: `${grid.cols} / ${grid.rows}` }}
          >
            <SceneSvg scene={scene} />
          </div>
        ) : (
          <div className="text-muted-foreground flex aspect-[3/2] flex-col items-center justify-center gap-3 px-6 text-center text-sm">
            <span>{t('scenes.loadError')}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => sceneResource.reload()}
            >
              {t('scenes.retry')}
            </Button>
          </div>
        )}
      </div>
      {scene ? (
        <p className="text-muted-foreground px-1 text-xs">
          {scene.grid.cols}×{scene.grid.rows} · {scene.name}
          {background === 'paper' ? ` · ${t('scenes.backgroundPaper')}` : ''}
        </p>
      ) : null}
    </div>
  );
}
