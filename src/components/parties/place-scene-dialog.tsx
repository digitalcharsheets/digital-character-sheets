'use client';

import { useEffect, useState } from 'react';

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
import type {
  PartyChapterRecord,
  PartyLocationRecord,
} from '@/lib/parties/shared';
import type { SceneSummaryView } from '@/lib/scene';

import {
  findPlacementOverlap,
  layoutErrorNotice,
  sceneLocationCompatibility,
  type LayoutNotice,
  type LayoutTarget,
} from './layout-client';
import {
  LayoutErrorAlert,
  LayoutWarning,
  MismatchList,
  TargetPlacementNote,
} from './layout-dialog-parts';
import { backgroundLabel, gridCellLabel } from './layout-labels';

interface ConfirmState {
  target: LayoutTarget;
  title: string;
  description: string;
}

/**
 * ─── LANDMARK: PLACE SCENE DIALOG ─────────────────────────────────────────
 * Перенос сцены: выбрать главу (сцена становится одиночной), «Без главы» или
 * локацию той же главы. Сцена в локации при переносе теряет позицию,
 * поэтому такие цели сначала спрашивают подтверждение, а перенос в другую
 * локацию ставит сцену в 0,0 — и сразу предупреждает, если клетка занята.
 *
 * Несовместимые по сетке/фону локации не выбираются: одиночную сцену можно
 * явно подстроить под локацию, а сцену из другой локации сначала нужно
 * сделать одиночной — иначе одна сцена разошлась бы с двумя локациями.
 */
export function PlaceSceneDialog({
  open,
  onOpenChange,
  scene,
  chapters,
  locations,
  scenes,
  onPlace,
  onMatchLocation,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Перемещаемая сцена; `null` — диалог закрыт. */
  scene: SceneSummaryView | null;
  chapters: readonly PartyChapterRecord[];
  locations: readonly PartyLocationRecord[];
  /** Все сцены стола: нужны имена и размеры мешающих сцен. */
  scenes: readonly SceneSummaryView[];
  onPlace: (target: LayoutTarget) => Promise<void>;
  /** Явная подстройка одиночной сцены под локацию. */
  onMatchLocation?: (locationId: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState<'target' | 'confirm'>('target');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<LayoutNotice | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep('target');
    setConfirm(null);
    setSubmitting(false);
    setError(null);
  }, [open, scene?.id]);

  if (!scene) return null;

  const currentLocation = scene.locationId
    ? (locations.find((item) => item.id === scene.locationId) ?? null)
    : null;
  const currentChapterId = scene.chapterId ?? currentLocation?.chapterId;
  const currentChapter =
    chapters.find((chapter) => chapter.id === currentChapterId) ?? null;
  const chapterLocations = currentChapterId
    ? locations.filter((location) => location.chapterId === currentChapterId)
    : [];
  const sceneById = new Map(scenes.map((item) => [item.id, item]));

  const run = async (task: () => Promise<void>) => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await task();
      onOpenChange(false);
    } catch (caught) {
      setError(layoutErrorNotice(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const askConfirm = (state: ConfirmState) => {
    setConfirm(state);
    setStep('confirm');
    setError(null);
  };

  const requestChapter = (chapter: PartyChapterRecord) => {
    const target: LayoutTarget = { kind: 'chapter', chapterId: chapter.id };
    if (currentLocation) {
      askConfirm({
        target,
        title: t('scenes.moveResetStandaloneTitle', {
          location: currentLocation.name,
        }),
        description: t('scenes.moveResetStandaloneDesc', {
          chapter: chapter.name,
          location: currentLocation.name,
        }),
      });
      return;
    }
    void run(() => onPlace(target));
  };

  const requestNoChapter = () => {
    const target: LayoutTarget = { kind: 'none' };
    if (currentLocation) {
      askConfirm({
        target,
        title: t('scenes.moveResetStandaloneTitle', {
          location: currentLocation.name,
        }),
        description: t('scenes.moveResetNoChapterDesc', {
          location: currentLocation.name,
        }),
      });
      return;
    }
    void run(() => onPlace(target));
  };

  const requestLocation = (location: PartyLocationRecord) => {
    const target: LayoutTarget = {
      kind: 'location',
      locationId: location.id,
      x: 0,
      y: 0,
    };
    if (currentLocation) {
      askConfirm({
        target,
        title: t('scenes.moveResetLocationTitle', { location: location.name }),
        description: t('scenes.moveResetLocationDesc', {
          from: currentLocation.name,
          location: location.name,
        }),
      });
      return;
    }
    void run(() => onPlace(target));
  };

  const isStandaloneCurrent = (chapterId: string | undefined) =>
    !currentLocation && scene.chapterId === chapterId;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setError(null);
          setStep('target');
          setConfirm(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent data-testid="place-scene-dialog" className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t('scenes.moveSceneTitle', { name: scene.name })}
          </DialogTitle>
          <DialogDescription>{t('scenes.moveSceneDesc')}</DialogDescription>
        </DialogHeader>

        {step === 'confirm' && confirm ? (
          <div className="space-y-3">
            <LayoutWarning
              title={confirm.title}
              description={confirm.description}
            />
            <LayoutErrorAlert notice={error} />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setStep('target');
                  setConfirm(null);
                  setError(null);
                }}
                data-testid="place-scene-back"
              >
                {t('common.back')}
              </Button>
              <Button
                type="button"
                disabled={submitting}
                onClick={() => void run(() => onPlace(confirm.target))}
                data-testid="place-scene-confirm"
              >
                {t('scenes.moveConfirm')}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">
                  {t('scenes.chapters')}
                </h3>
                <div className="space-y-1.5">
                  {chapters.map((chapter) => {
                    const current = isStandaloneCurrent(chapter.id);
                    return (
                      <div
                        key={chapter.id}
                        data-testid="place-scene-chapter-row"
                        data-chapter-id={chapter.id}
                        className="border-border flex items-center justify-between gap-2 rounded-md border px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {chapter.name}
                          </p>
                          <p className="text-muted-foreground text-xs">
                            {current
                              ? t('scenes.moveCurrent')
                              : t('scenes.moveTargetChapterHint')}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant={current ? 'ghost' : 'outline'}
                          disabled={current || submitting}
                          aria-label={
                            current
                              ? t('scenes.moveCurrent')
                              : currentLocation
                                ? t('scenes.moveToChapterNamed', {
                                    name: chapter.name,
                                  })
                                : t('scenes.moveToTargetNamed', {
                                    name: chapter.name,
                                  })
                          }
                          data-testid="place-scene-chapter"
                          data-chapter-id={chapter.id}
                          onClick={() => requestChapter(chapter)}
                        >
                          {current
                            ? t('scenes.moveCurrent')
                            : currentLocation
                              ? t('scenes.makeStandalone')
                              : t('scenes.moveHere')}
                        </Button>
                      </div>
                    );
                  })}
                  <div
                    data-testid="place-scene-chapter-row"
                    className="border-border flex items-center justify-between gap-2 rounded-md border px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {t('scenes.moveNoChapterTarget')}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {!currentLocation && !scene.chapterId
                          ? t('scenes.moveCurrent')
                          : t('scenes.moveNoChapterHint')}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={
                        (!currentLocation && !scene.chapterId) || submitting
                      }
                      aria-label={t('scenes.moveToTargetNamed', {
                        name: t('scenes.moveNoChapterTarget'),
                      })}
                      data-testid="place-scene-no-chapter"
                      onClick={requestNoChapter}
                    >
                      {!currentLocation && !scene.chapterId
                        ? t('scenes.moveCurrent')
                        : t('scenes.moveHere')}
                    </Button>
                  </div>
                </div>
              </section>

              <section className="space-y-2">
                <h3 className="text-sm font-semibold">
                  {currentChapter
                    ? t('scenes.moveToLocation', {
                        chapter: currentChapter.name,
                      })
                    : t('scenes.locations')}
                </h3>
                {!currentChapterId ? (
                  <p className="text-muted-foreground text-xs">
                    {t('scenes.moveAssignChapterFirst')}
                  </p>
                ) : chapterLocations.length === 0 ? (
                  <p className="text-muted-foreground text-xs">
                    {t('scenes.moveNoLocations')}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {chapterLocations.map((location) => {
                      const current = scene.locationId === location.id;
                      const compat = sceneLocationCompatibility(
                        scene,
                        location,
                      );
                      const blocker =
                        currentLocation && compat.compatible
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
                          key={location.id}
                          data-testid="place-scene-location-row"
                          data-location-id={location.id}
                          className="border-border space-y-1.5 rounded-md border px-2.5 py-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                                {location.name}
                              </p>
                              <p className="text-muted-foreground text-xs">
                                {gridCellLabel(location.grid, t)} ·{' '}
                                {backgroundLabel(location.background, t)}
                              </p>
                            </div>
                            {current ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled
                                data-testid="place-scene-location"
                                data-location-id={location.id}
                              >
                                {t('scenes.moveCurrentLocation')}
                              </Button>
                            ) : compat.compatible &&
                              currentLocation &&
                              blocker ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled
                                data-testid="place-scene-location"
                                data-location-id={location.id}
                              >
                                {t('scenes.moveHere')}
                              </Button>
                            ) : compat.compatible ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={submitting}
                                aria-label={t('scenes.moveToLocationNamed', {
                                  name: location.name,
                                })}
                                data-testid="place-scene-location"
                                data-location-id={location.id}
                                onClick={() => requestLocation(location)}
                              >
                                {t('scenes.moveHere')}
                              </Button>
                            ) : currentLocation ? null : onMatchLocation ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={submitting}
                                aria-label={t('scenes.matchLocation')}
                                data-testid="place-scene-match"
                                data-location-id={location.id}
                                onClick={() =>
                                  void run(() => onMatchLocation(location.id))
                                }
                              >
                                {t('scenes.matchLocation')}
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled
                                data-testid="place-scene-location"
                                data-location-id={location.id}
                              >
                                {t('scenes.moveHere')}
                              </Button>
                            )}
                          </div>
                          {current ? null : !compat.compatible ? (
                            <>
                              <MismatchList scene={scene} location={location} />
                              <div className="space-y-0.5 text-xs">
                                <p className="text-muted-foreground">
                                  {currentLocation
                                    ? t('scenes.mismatchInLocation', {
                                        location: currentLocation.name,
                                      })
                                    : t('scenes.mismatchBlocked')}
                                </p>
                                {!currentLocation && onMatchLocation ? (
                                  <p className="text-muted-foreground">
                                    {t('scenes.matchLocationHint')}
                                  </p>
                                ) : null}
                              </div>
                            </>
                          ) : currentLocation && blocker ? (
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
                  </div>
                )}
              </section>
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
