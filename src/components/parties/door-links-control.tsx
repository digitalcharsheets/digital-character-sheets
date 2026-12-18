'use client';

import { useMemo, useRef, useState } from 'react';

import { DoorOpen } from 'lucide-react';

import { fetchSceneRecord } from '@/components/scene/scene-client';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import {
  planAdjacentDoorLinks,
  type DoorLinkPlan,
  type DoorLinkScene,
} from '@/lib/parties/layout-door-links';
import type { PartyLocationRecord } from '@/lib/parties/shared';
import type { ScenePortal, SceneSummaryView } from '@/lib/scene';

import { DoorLinksDialog } from './door-links-dialog';
import type { LayoutNotice } from './layout-client';
import type { SceneLibraryController } from './use-scene-library';

/**
 * ─── LANDMARK: DOOR LINKS CONTROL ─────────────────────────────────────────
 * Кнопка «Связать двери» и оркестрация авто-связи в обзоре локации: перед
 * показом подтверждения план считается по свежим GM-записям (примитивы и
 * порталы могли измениться в редакторе), а применение идёт последовательно
 * через `saveScenePortals` — очередь, свежий `If-Match` и перечитывание
 * списка уже внутри неё.
 *
 * Уже применённые PATCH-и не откатываются: если очередная сцена не
 * сохранилась, обзор показывает ошибку, а повторное нажатие пересчитывает
 * план на свежих данных и доделывает оставшиеся пары. Целые пары видны как
 * `already-linked`, а пара с сохранённым прямым порталом — как доделывание
 * обратной стороны: существующий портал не перезаписывается, добавляется
 * только обратный. Порталы в локальную карту обзора кладутся сразу, чтобы
 * стрелки не ждали перезагрузки.
 */
export function DoorLinksControl({
  partyId,
  location,
  scenes,
  library,
  onPortalsSaved,
  onError,
  onClearError,
}: {
  partyId: string;
  location: PartyLocationRecord;
  scenes: readonly SceneSummaryView[];
  library: Pick<SceneLibraryController, 'saveScenePortals' | 'reportError'>;
  /** Только что сохранённые порталы сцены — для стрелок на карте. */
  onPortalsSaved: (sceneId: string, portals: readonly ScenePortal[]) => void;
  onError: (notice: LayoutNotice) => void;
  onClearError: () => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [plan, setPlan] = useState<DoorLinkPlan | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const basePortalsRef = useRef<ReadonlyMap<string, ScenePortal[]>>(new Map());
  const names = useMemo(
    () => new Map(scenes.map((scene) => [scene.id, scene.name])),
    [scenes],
  );
  const busy = loading || applying;

  /**
   * Свежие GM-записи сцен локации: из них берутся примитивы (двери) и
   * текущие порталы, а расстановка — из `location.scenes`. Пропавшую сцену
   * (404) пропускаем: её пары просто не попадут в план.
   */
  const readFreshScenes = async (): Promise<{
    doorScenes: DoorLinkScene[];
    basePortals: Map<string, ScenePortal[]>;
  }> => {
    const placements = new Map(
      location.scenes.map((placement) => [placement.sceneId, placement]),
    );
    const records = await Promise.all(
      location.scenes.map((placement) =>
        fetchSceneRecord(partyId, placement.sceneId),
      ),
    );
    const doorScenes: DoorLinkScene[] = [];
    const basePortals = new Map<string, ScenePortal[]>();
    for (const record of records) {
      const placement = record ? placements.get(record.id) : undefined;
      if (!record || !placement) continue;
      basePortals.set(
        record.id,
        (record.portals ?? []).map((portal) => ({ ...portal })),
      );
      doorScenes.push({
        id: record.id,
        grid: record.grid,
        placement: { x: placement.x, y: placement.y },
        primitives: record.primitives,
        portals: record.portals,
      });
    }
    return { doorScenes, basePortals };
  };

  const start = async (): Promise<void> => {
    if (busy) return;
    onClearError();
    setLoading(true);
    try {
      const { doorScenes, basePortals } = await readFreshScenes();
      const nextPlan = planAdjacentDoorLinks(doorScenes);
      if (nextPlan.links.length === 0) {
        toast({
          title: t('scenes.doorLinksNothing'),
          description: t('scenes.doorLinksNothingDesc'),
        });
        return;
      }
      basePortalsRef.current = basePortals;
      setPlan(nextPlan);
      setOpen(true);
    } catch {
      onError({ key: 'scenes.doorLinksLoadError' });
    } finally {
      setLoading(false);
    }
  };

  const confirm = async (): Promise<void> => {
    if (!plan || applying) return;
    setApplying(true);
    onClearError();
    // Копия порталов на момент плана: после первого PATCH массивы сцен
    // меняются, и следующая пара должна дописываться к актуальному списку,
    // а не к снимку из начала серии.
    const current = new Map(basePortalsRef.current);
    let applied = 0;
    let completed = 0;
    let created = 0;
    try {
      for (const link of plan.links) {
        const appendPortal = async (
          sceneId: string,
          portal: ScenePortal,
        ): Promise<void> => {
          const next = [...(current.get(sceneId) ?? []), portal];
          const saved = await library.saveScenePortals(sceneId, next);
          const savedPortals = (saved.portals ?? next).map((item) => ({
            ...item,
          }));
          current.set(sceneId, savedPortals);
          created += 1;
          onPortalsSaved(sceneId, savedPortals);
        };
        // В доделывании прямой портал уже сохранён: его не перезаписываем,
        // добавляем только обратный.
        if (link.mode !== 'complete') {
          await appendPortal(link.sourceSceneId, link.portal);
        }
        await appendPortal(link.targetSceneId, link.reversePortal);
        applied += 1;
        if (link.mode === 'complete') completed += 1;
      }
      setOpen(false);
      setPlan(null);
      toast({
        title: t('scenes.doorLinksDone', { count: applied }),
        ...(completed > 0
          ? {
              description: t('scenes.doorLinksDoneComplete', {
                count: completed,
              }),
            }
          : {}),
      });
    } catch (error) {
      setOpen(false);
      setPlan(null);
      onError(
        library.reportError(error, {
          canvas: { cols: location.cols, rows: location.rows },
          locationName: location.name,
        }),
      );
      toast({
        variant: 'destructive',
        title: t('scenes.doorLinksFailed'),
        description:
          created > 0
            ? t('scenes.doorLinksPartial', { count: created })
            : undefined,
      });
    } finally {
      setApplying(false);
    }
  };

  const handleOpenChange = (next: boolean): void => {
    if (applying) return;
    setOpen(next);
    if (!next) setPlan(null);
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy || scenes.length < 2}
        aria-busy={busy || undefined}
        title={scenes.length < 2 ? t('scenes.portalNoTargets') : undefined}
        onClick={() => void start()}
        data-testid="location-link-doors"
      >
        <DoorOpen className="h-4 w-4" aria-hidden />
        {t('scenes.doorLinksButton')}
      </Button>
      <DoorLinksDialog
        open={open}
        plan={plan}
        names={names}
        applying={applying}
        onOpenChange={handleOpenChange}
        onConfirm={() => void confirm()}
      />
    </>
  );
}
