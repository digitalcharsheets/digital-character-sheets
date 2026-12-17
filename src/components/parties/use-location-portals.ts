'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { fetchSceneRecord } from '@/components/scene/scene-client';
import type { ScenePortal } from '@/lib/scene';

/**
 * ─── LANDMARK: LOCATION PORTALS ────────────────────────────────────────────
 * Переходы локации для обзора: `SceneSummaryView` порталов не содержит (они
 * GM-only и в список/ТВ не входят), поэтому обзор загружает GM-записи сцен
 * локации через существующий `GET /scenes/{id}` и собирает карту
 * `sceneId → portals`. Запросы ленивые: только для сцен открытой локации.
 *
 * `rev` сцены — ключ перезагрузки: сохранение переходов и правки в редакторе
 * двигают ревизию, и стрелки на карте обновляются. Сохранение перехода
 * кладёт новый массив сразу, не дожидаясь перезагрузки списка.
 */
export interface LocationPortalsState {
  portalsByScene: ReadonlyMap<string, readonly ScenePortal[]>;
  loading: boolean;
  failed: boolean;
  /** Локально применить только что сохранённые переходы сцены. */
  setScenePortals: (sceneId: string, portals: readonly ScenePortal[]) => void;
  reload: () => void;
}

export function useLocationPortals({
  partyId,
  scenes,
}: {
  partyId: string;
  /** Сцены открытой локации с ревизиями: по ним перезагружаются порталы. */
  scenes: readonly { id: string; rev: number }[];
}): LocationPortalsState {
  const [portalsByScene, setPortalsByScene] = useState<
    Map<string, ScenePortal[]>
  >(new Map());
  const [loading, setLoading] = useState(scenes.length > 0);
  const [failed, setFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const key = useMemo(
    () =>
      scenes
        .map((scene) => `${scene.id}:${scene.rev}`)
        .sort()
        .join(','),
    [scenes],
  );
  const ids = useMemo(() => scenes.map((scene) => scene.id), [scenes]);
  // Эффект перезапускается по строке `key` (состав + ревизии), а свежий
  // список id читает из ref: перестановка сцен меняет ссылку массива, но не
  // ревизии, и не должна перезагружать порталы на каждом перетаскивании.
  const idsRef = useRef(ids);

  useEffect(() => {
    idsRef.current = ids;
  }, [ids]);

  useEffect(() => {
    let cancelled = false;
    const currentIds = idsRef.current;
    if (currentIds.length === 0) {
      setPortalsByScene(new Map());
      setLoading(false);
      setFailed(false);
      return;
    }
    setLoading(true);
    setFailed(false);
    void (async () => {
      try {
        const records = await Promise.all(
          currentIds.map((sceneId) => fetchSceneRecord(partyId, sceneId)),
        );
        if (cancelled) return;
        const next = new Map<string, ScenePortal[]>();
        records.forEach((record, index) => {
          if (record && record.portals && record.portals.length > 0) {
            next.set(
              currentIds[index],
              record.portals.map((portal) => ({ ...portal })),
            );
          }
        });
        setPortalsByScene(next);
        setLoading(false);
      } catch {
        // Обзор работает и без стрелок: список сцен и расстановка важнее.
        if (cancelled) return;
        setFailed(true);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key, partyId, reloadTick]);

  const setScenePortals = useCallback(
    (sceneId: string, portals: readonly ScenePortal[]) => {
      setPortalsByScene((current) => {
        const next = new Map(current);
        next.set(
          sceneId,
          portals.map((portal) => ({ ...portal })),
        );
        return next;
      });
    },
    [],
  );

  const reload = useCallback(() => setReloadTick((tick) => tick + 1), []);

  return { portalsByScene, loading, failed, setScenePortals, reload };
}
