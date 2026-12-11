'use client';

import { useCallback, useEffect, useState } from 'react';

import { ExternalLink, Link2 } from 'lucide-react';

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

import { SceneSvg } from './scene-svg';

/**
 * ─── LANDMARK: PLAYER SCENES ──────────────────────────────────────────────
 * Вкладка «Сцены» глазами игрока: только сцены, которые мастер открыл
 * (`visibleToPlayers`), и только read-only. Список и карта приходят из
 * `/api/parties/:id/scenes/visible*` — сервер уже вырезал скрытые токены и
 * HP без `showHp`, поэтому компонент не фильтрует ничего сам.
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
  const [screen, setScreen] = useState<{
    active: boolean;
    displayable?: boolean;
    path?: string;
  } | null>(null);

  const loadList = useCallback(async () => {
    try {
      const [response, screenResponse] = await Promise.all([
        fetch(`/api/parties/${partyId}/scenes/visible`, {
          cache: 'no-store',
        }),
        fetch(`/api/parties/${partyId}/display/visible`, {
          cache: 'no-store',
        }),
      ]);
      if (!response.ok) throw new Error(`visible scenes ${response.status}`);
      const body = (await response.json()) as {
        scenes?: PlayerSceneSummaryView[];
      };
      if (screenResponse.ok) {
        const display = (await screenResponse.json()) as {
          display?: { active: boolean; displayable?: boolean; path?: string };
        };
        setScreen(display.display ?? null);
      }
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

  const screenCard = screen?.active ? (
    <div
      data-testid="player-screen-link"
      className="border-border bg-background flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2"
    >
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">
        <Link2 className="h-4 w-4" aria-hidden />
        {t('scenes.playerScreen')}
      </h2>
      {screen.displayable && screen.path ? (
        <>
          <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
            {t('scenes.playerScreenHint')}
          </span>
          <Button type="button" size="sm" variant="outline" asChild>
            <a href={screen.path} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              {t('scenes.playerScreenOpen')}
            </a>
          </Button>
        </>
      ) : (
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
          {t('scenes.playerScreenStale')}
        </span>
      )}
    </div>
  ) : null;

  // Экран стола зависит от ссылки, а не от наличия публичных сцен: если
  // мастер открыл ТВ, но сцен игрокам не показывал — ссылка всё равно нужна.
  if (list.length === 0) {
    return (
      <div className="space-y-3" data-testid="player-scenes">
        {screenCard}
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
      {screenCard}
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
