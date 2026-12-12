'use client';

import { useCallback, useEffect, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import type {
  PlayerSceneSummaryView,
  SceneBackground,
  SceneGrid,
} from '@/lib/parties/scene-types';
import type { DisplaySceneView } from '@/lib/parties/types';
import { cn } from '@/lib/utils';

import { DisplayLinkBox } from './display-link-box';
import { SceneSvg } from './scene-svg';

/**
 * ─── LANDMARK: PLAYER SCENES ──────────────────────────────────────────────
 * Вкладка «Сцены» глазами игрока: только сцены, которые мастер открыл
 * (`visibleToPlayers`), и только read-only. Список и карта приходят из
 * `/api/parties/:id/scenes/visible*` — сервер уже вырезал скрытые токены и
 * HP без `showHp`, поэтому компонент не фильтрует ничего сам.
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
  const [list, setList] = useState<PlayerSceneSummaryView[] | null>(null);
  const [error, setError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scene, setScene] = useState<DisplaySceneView | null>(null);
  const [loading, setLoading] = useState(false);

  const loadList = useCallback(async () => {
    try {
      const response = await fetch(`/api/parties/${partyId}/scenes/visible`, {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`visible scenes ${response.status}`);
      const body = (await response.json()) as {
        scenes?: PlayerSceneSummaryView[];
      };
      const scenes = body.scenes ?? [];
      setList(scenes);
      setSelectedId((current) => current ?? scenes[0]?.id ?? null);
      setError(false);
    } catch {
      setError(true);
    }
  }, [partyId]);

  useEffect(() => {
    const kickoff = window.setTimeout(() => void loadList(), 0);
    return () => window.clearTimeout(kickoff);
  }, [loadList]);

  useEffect(() => {
    if (!selectedId) {
      const timer = window.setTimeout(() => setScene(null), 0);
      return () => window.clearTimeout(timer);
    }
    let cancelled = false;
    const kickoff = window.setTimeout(() => {
      setLoading(true);
      void (async () => {
        try {
          const response = await fetch(
            `/api/parties/${partyId}/scenes/visible/${selectedId}`,
            { cache: 'no-store' },
          );
          if (!response.ok) throw new Error(`visible scene ${response.status}`);
          const body = (await response.json()) as { scene?: DisplaySceneView };
          if (!cancelled) setScene(body.scene ?? null);
        } catch {
          if (!cancelled) setScene(null);
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(kickoff);
    };
  }, [partyId, selectedId]);

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex items-center gap-3">
          {t('scenes.playerLoadError')}
          <Button size="sm" variant="outline" onClick={() => void loadList()}>
            {t('scenes.retry')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (list === null) {
    return (
      <div className="space-y-3" data-testid="player-scenes-loading">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="aspect-[3/2] w-full" />
      </div>
    );
  }

  // Экран стола зависит от ссылки, а не от наличия публичных сцен: если
  // мастер открыл ТВ, но сцен игрокам не показывал — ссылка всё равно нужна.
  if (list.length === 0) {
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

  const selected = list.find((item) => item.id === selectedId) ?? list[0];
  const grid: SceneGrid | null = scene?.grid ?? selected?.grid ?? null;
  const background: SceneBackground = scene?.background ?? 'stone-dark';

  return (
    <div className="space-y-3" data-testid="player-scenes">
      <DisplayLinkBox partyId={partyId} audience="player" />
      <div
        role="listbox"
        aria-label={t('parties.tabsScenes')}
        className="flex flex-wrap gap-1.5"
      >
        {list.map((item) => (
          <Button
            key={item.id}
            type="button"
            role="option"
            aria-selected={item.id === selectedId}
            variant={item.id === selectedId ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setSelectedId(item.id)}
          >
            {item.name}
          </Button>
        ))}
      </div>

      <div className="border-border bg-card relative rounded-lg border p-2">
        {loading && !scene ? (
          <div className="flex aspect-[3/2] items-center justify-center">
            <Skeleton className="h-full w-full" />
          </div>
        ) : scene && grid ? (
          <div
            className="w-full"
            style={{ aspectRatio: `${grid.cols} / ${grid.rows}` }}
          >
            <SceneSvg scene={scene} />
          </div>
        ) : (
          <div
            className={cn(
              'text-muted-foreground flex aspect-[3/2] items-center justify-center text-sm',
            )}
          >
            {t('scenes.playerLoadError')}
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
