'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { fetchSceneRecord } from '@/components/scene/scene-client';
import { SceneViewer } from '@/components/scene/scene-viewer';
import { useOcclusionMode } from '@/components/scene/use-occlusion-mode';
import { useSceneData } from '@/components/scene/use-scene-data';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import { PARTY_TOPICS, partyEventsPath } from '@/lib/parties/shared';
import type { SceneRecord } from '@/lib/scene';

import { tableRunPath } from './gm-run-routes';
import { LocationOverview } from './location-overview';
import { LocationViewer } from './location-viewer';
import { ScenesLibrary } from './scenes-library';
import { useSceneLibrary } from './use-scene-library';

/**
 * ─── LANDMARK: GM SCENES LAUNCHER ─────────────────────────────────────────
 * Вкладка «Сцены» мастера — не второй редактор, а читаемый лаунчер: главы и
 * локации с превью, статус активной сцены, просмотр сцены/локации и переходы
 * в мастерскую. Управление, порядок и эфир остаются в `/gm`.
 */
export function GmScenesLauncher({
  partyId,
  archived,
}: {
  partyId: string;
  archived: boolean;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const {
    list,
    listError,
    loadList,
    setList,
    applyList,
    reorderScenes,
    memberColors,
  } = useSceneData(partyId, {
    initialScene: 'active',
    remember: false,
    live: {
      streamUrl: partyEventsPath(partyId),
      scenesTopic: PARTY_TOPICS.scenes,
    },
  });
  const library = useSceneLibrary({
    partyId,
    readOnly: true,
    list,
    setList,
    applyList,
    reorderScenes,
  });
  const { mode: occlusionMode, toggle: toggleOcclusion } = useOcclusionMode();
  const [viewerSceneId, setViewerSceneId] = useState<string | null>(null);
  const [viewerScene, setViewerScene] = useState<SceneRecord | null>(null);
  const [viewerLocationId, setViewerLocationId] = useState<string | null>(null);
  const [focusLocationId, setFocusLocationId] = useState<string | null>(null);

  useEffect(() => {
    if (!viewerSceneId) return;
    let cancelled = false;
    void fetchSceneRecord(partyId, viewerSceneId).then((record) => {
      if (!cancelled) setViewerScene(record);
    });
    return () => {
      cancelled = true;
    };
  }, [partyId, viewerSceneId]);

  const openSceneViewer = (sceneId: string) => {
    setViewerScene(null);
    setViewerSceneId(sceneId);
  };
  const restoreLocationFocusRef = useRef(false);
  const closeSceneViewer = () => {
    if (viewerLocationId) restoreLocationFocusRef.current = true;
    setViewerSceneId(null);
    setViewerScene(null);
  };
  useEffect(() => {
    if (viewerSceneId || !restoreLocationFocusRef.current) return;
    restoreLocationFocusRef.current = false;
    const frame = requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>('[data-testid="location-viewer-frame"]')
        ?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [viewerSceneId]);
  const openLocationViewer = (locationId: string) => {
    closeSceneViewer();
    setViewerLocationId(locationId);
  };

  if (listError) {
    return (
      <Alert variant="destructive" data-testid="gm-scenes-launcher">
        <AlertDescription className="flex items-center gap-3">
          {t('scenes.loadError')}
          <Button size="sm" variant="outline" onClick={() => void loadList()}>
            {t('scenes.retry')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (list === null) {
    return (
      <div data-testid="gm-scenes-launcher" className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const workspacePath = tableRunPath(partyId);
  const activeScene = list.scenes.find(
    (scene) => scene.id === list.activeSceneId,
  );
  const viewerLocation = viewerLocationId
    ? (list.locations.find((item) => item.id === viewerLocationId) ?? null)
    : null;

  return (
    <div data-testid="gm-scenes-launcher" className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p
            className="text-sm font-medium"
            data-testid="gm-scenes-launcher-live"
          >
            {activeScene
              ? t('scenes.onAirNamed', { name: activeScene.name })
              : t('scenes.notOnAir')}
          </p>
          <p className="text-muted-foreground text-xs">
            {t('scenes.launcherHint')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {archived ? null : (
            <Button asChild size="sm">
              <Link href={workspacePath}>{t('scenes.openWorkspace')}</Link>
            </Button>
          )}
          {archived || !activeScene ? null : (
            <Button asChild size="sm" variant="outline">
              <Link href={`${workspacePath}?mode=edit&scene=${activeScene.id}`}>
                {t('scenes.runEditScene')}
              </Link>
            </Button>
          )}
        </div>
      </div>

      {library.currentLocation ? (
        <LocationOverview
          partyId={partyId}
          list={list}
          location={library.currentLocation}
          chapter={library.activeChapter}
          readOnly
          library={library}
          onBack={() => {
            const id = library.currentLocation?.id ?? null;
            library.closeLocation();
            setFocusLocationId(id);
          }}
          onOpenEditor={(sceneId) =>
            router.push(`${workspacePath}?mode=edit&scene=${sceneId}`)
          }
          onShowActive={() => undefined}
          onCreateScene={() => undefined}
        />
      ) : (
        <ScenesLibrary
          partyId={partyId}
          list={list}
          readOnly
          library={library}
          onOpenViewer={openSceneViewer}
          onOpenLocationViewer={openLocationViewer}
          onOpenEditor={(sceneId) =>
            router.push(`${workspacePath}?mode=edit&scene=${sceneId}`)
          }
          focusLocationId={focusLocationId}
          onFocusHandled={() => setFocusLocationId(null)}
          onActivateScene={() => undefined}
          onDeleteScene={() => undefined}
          onCreateScene={() => undefined}
        />
      )}

      {viewerLocation ? (
        <LocationViewer
          partyId={partyId}
          location={viewerLocation}
          scenes={list.scenes}
          activeSceneId={list.activeSceneId}
          onOpenScene={(sceneId) => {
            openSceneViewer(sceneId);
          }}
          onOpenOverview={() => {
            const id = viewerLocation.id;
            setViewerLocationId(null);
            library.selectLocation(id);
          }}
          onClose={() => setViewerLocationId(null)}
        />
      ) : null}
      {viewerSceneId && viewerScene ? (
        <SceneViewer
          scene={viewerScene}
          memberColors={memberColors}
          occlusionMode={occlusionMode}
          onClose={closeSceneViewer}
          onToggleOcclusion={toggleOcclusion}
          onRun={
            archived
              ? undefined
              : () => {
                  const id = viewerScene.id;
                  closeSceneViewer();
                  router.push(
                    `${workspacePath}?scene=${encodeURIComponent(id)}`,
                  );
                }
          }
          onEdit={
            archived
              ? undefined
              : () => {
                  const id = viewerScene.id;
                  closeSceneViewer();
                  router.push(`${workspacePath}?mode=edit&scene=${id}`);
                }
          }
        />
      ) : null}
    </div>
  );
}
