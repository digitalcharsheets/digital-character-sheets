'use client';

import { useEffect, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useTranslation } from '@/context/language-context';
import type { PartyLocationRecord } from '@/lib/parties/shared';
import { SCENE_LIMITS, type SceneSummaryView } from '@/lib/scene';

import {
  findPlacementOverlap,
  layoutErrorNotice,
  sceneLocationCompatibility,
  type LayoutNotice,
} from './layout-client';
import {
  LayoutErrorAlert,
  LayoutWarning,
  MismatchList,
  TargetPlacementNote,
} from './layout-dialog-parts';
import { backgroundLabel, gridCellLabel } from './layout-labels';

interface MoveConfirm {
  scene: SceneSummaryView;
  origin: PartyLocationRecord;
}

/**
 * ─── LANDMARK: ADD SCENE DIALOG ───────────────────────────────────────────
 * Наполнение локации из её обзора: одиночные сцены главы и сцены из других
 * локаций той же главы. Одиночная сцена встаёт в свободную клетку; сцена из
 * другой локации переносится с предупреждением, что позиция сбрасывается в
 * 0,0. Несовпадение сетки/фона блокирует добавление с понятной причиной:
 * одиночную сцену можно явно подстроить под локацию, а сцену из другой
 * локации — только после того, как она станет одиночной.
 */
export function AddSceneDialog({
  open,
  onOpenChange,
  location,
  chapterName,
  scenes,
  locations,
  onAddStandalone,
  onMoveFromLocation,
  onMatchLocation,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  location: PartyLocationRecord;
  chapterName: string;
  /** Все сцены стола в глобальном порядке. */
  scenes: readonly SceneSummaryView[];
  locations: readonly PartyLocationRecord[];
  onAddStandalone: (sceneId: string) => Promise<void>;
  onMoveFromLocation: (sceneId: string) => Promise<void>;
  onMatchLocation: (sceneId: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState<MoveConfirm | null>(null);
  const [busySceneId, setBusySceneId] = useState<string | null>(null);
  const [error, setError] = useState<LayoutNotice | null>(null);

  useEffect(() => {
    if (!open) return;
    setConfirm(null);
    setBusySceneId(null);
    setError(null);
  }, [location.id, open]);

  const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
  const otherLocations = locations.filter(
    (item) => item.chapterId === location.chapterId && item.id !== location.id,
  );
  const originByScene = new Map<string, PartyLocationRecord>();
  for (const item of otherLocations) {
    for (const placement of item.scenes) {
      originByScene.set(placement.sceneId, item);
    }
  }
  const standalone = scenes.filter(
    (scene) => scene.chapterId === location.chapterId,
  );
  const fromLocations = scenes
    .filter((scene) => originByScene.has(scene.id))
    .map((scene) => ({ scene, origin: originByScene.get(scene.id)! }));
  const atLimit =
    location.scenes.length >= SCENE_LIMITS.scenesPerLocation ||
    busySceneId !== null;

  const run = async (sceneId: string, task: () => Promise<void>) => {
    if (busySceneId) return;
    setBusySceneId(sceneId);
    setError(null);
    try {
      await task();
      onOpenChange(false);
    } catch (caught) {
      setError(layoutErrorNotice(caught));
    } finally {
      setBusySceneId(null);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setConfirm(null);
          setError(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent data-testid="add-scene-dialog" className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t('scenes.addSceneTitle', { location: location.name })}
          </DialogTitle>
          <DialogDescription>
            {t('scenes.addSceneDesc', { chapter: chapterName })}
          </DialogDescription>
        </DialogHeader>

        {confirm ? (
          <div className="space-y-3">
            <LayoutWarning
              title={t('scenes.addSceneMoveTitle', {
                location: confirm.origin.name,
              })}
              description={t('scenes.addSceneMoveDesc', {
                target: location.name,
                location: confirm.origin.name,
              })}
            />
            <LayoutErrorAlert notice={error} />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setConfirm(null);
                  setError(null);
                }}
                data-testid="add-scene-back"
              >
                {t('common.back')}
              </Button>
              <Button
                type="button"
                disabled={busySceneId !== null}
                onClick={() =>
                  void run(confirm.scene.id, () =>
                    onMoveFromLocation(confirm.scene.id),
                  )
                }
                data-testid="add-scene-confirm"
              >
                {t('scenes.moveConfirm')}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            {atLimit && !busySceneId ? (
              <Alert variant="warning" data-testid="add-scene-limit">
                <AlertDescription>
                  {t('scenes.addSceneLimit', {
                    limit: SCENE_LIMITS.scenesPerLocation,
                  })}
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
              {standalone.length === 0 && fromLocations.length === 0 ? (
                <Alert data-testid="add-scene-empty">
                  <AlertDescription>
                    {t('scenes.addSceneNone')}
                  </AlertDescription>
                </Alert>
              ) : null}
              {standalone.length > 0 ? (
                <section className="space-y-1.5">
                  <h3 className="text-sm font-semibold">
                    {t('scenes.addSceneStandalone', { chapter: chapterName })}
                  </h3>
                  {standalone.map((scene) => {
                    const compat = sceneLocationCompatibility(scene, location);
                    return (
                      <div
                        key={scene.id}
                        data-testid="add-scene-row"
                        data-scene-id={scene.id}
                        data-origin="standalone"
                        className="border-border space-y-1.5 rounded-md border px-2.5 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">
                              {scene.name}
                            </p>
                            <p className="text-muted-foreground text-xs">
                              {gridCellLabel(scene.grid, t)} ·{' '}
                              {backgroundLabel(scene.background, t)}
                            </p>
                          </div>
                          {compat.compatible ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={atLimit}
                              aria-label={t('scenes.addSceneNamed', {
                                name: scene.name,
                              })}
                              data-testid="add-scene-add"
                              onClick={() =>
                                void run(scene.id, () =>
                                  onAddStandalone(scene.id),
                                )
                              }
                            >
                              {t('scenes.addSceneAction')}
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={atLimit}
                              aria-label={t('scenes.matchSceneNamed', {
                                name: scene.name,
                              })}
                              data-testid="add-scene-match"
                              onClick={() =>
                                void run(scene.id, () =>
                                  onMatchLocation(scene.id),
                                )
                              }
                            >
                              {t('scenes.matchLocation')}
                            </Button>
                          )}
                        </div>
                        {compat.compatible ? (
                          <p className="text-muted-foreground text-xs">
                            {t('scenes.moveTargetLocationHint')}
                          </p>
                        ) : (
                          <>
                            <MismatchList scene={scene} location={location} />
                            <p className="text-muted-foreground text-xs">
                              {t('scenes.mismatchBlocked')}{' '}
                              {t('scenes.matchLocationHint')}
                            </p>
                          </>
                        )}
                      </div>
                    );
                  })}
                </section>
              ) : null}
              {fromLocations.length > 0 ? (
                <section className="space-y-1.5">
                  <h3 className="text-sm font-semibold">
                    {t('scenes.addSceneFromLocation', {
                      location: otherLocations
                        .map((item) => item.name)
                        .join(', '),
                    })}
                  </h3>
                  {fromLocations.map(({ scene, origin }) => {
                    const compat = sceneLocationCompatibility(scene, location);
                    const blocker = compat.compatible
                      ? findPlacementOverlap(location.scenes, sceneById, {
                          sceneId: scene.id,
                          x: 0,
                          y: 0,
                          cols: scene.grid.cols,
                          rows: scene.grid.rows,
                        })
                      : null;
                    return (
                      <div
                        key={scene.id}
                        data-testid="add-scene-row"
                        data-scene-id={scene.id}
                        data-origin="location"
                        className="border-border space-y-1.5 rounded-md border px-2.5 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                              {scene.name}
                            </p>
                            <p className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                              <Badge variant="secondary">
                                {t('scenes.addSceneFromLocation', {
                                  location: origin.name,
                                })}
                              </Badge>
                              {gridCellLabel(scene.grid, t)} ·{' '}
                              {backgroundLabel(scene.background, t)}
                            </p>
                          </div>
                          {!compat.compatible ? null : blocker ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled
                              data-testid="add-scene-move"
                            >
                              {t('scenes.addSceneMoveAction')}
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={atLimit}
                              aria-label={t('scenes.addSceneMoveNamed', {
                                name: scene.name,
                              })}
                              data-testid="add-scene-move"
                              onClick={() => {
                                setConfirm({ scene, origin });
                                setError(null);
                              }}
                            >
                              {t('scenes.addSceneMoveAction')}
                            </Button>
                          )}
                        </div>
                        {!compat.compatible ? (
                          <>
                            <MismatchList scene={scene} location={location} />
                            <p className="text-muted-foreground text-xs">
                              {t('scenes.mismatchInLocation', {
                                location: origin.name,
                              })}
                            </p>
                          </>
                        ) : blocker ? (
                          <TargetPlacementNote
                            blockerName={sceneById.get(blocker)?.name ?? ''}
                            locationName={location.name}
                          />
                        ) : (
                          <TargetPlacementNote locationName={location.name} />
                        )}
                      </div>
                    );
                  })}
                </section>
              ) : null}
            </div>
            <LayoutErrorAlert notice={error} />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                {t('common.cancel')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
