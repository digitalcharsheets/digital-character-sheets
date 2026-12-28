import type { ScenePatch, SceneRecord } from '@/lib/scene';

import { validateSceneLayout, type PartyLocationRecord } from './layout';
import { autoFitSceneResize } from './layout-resize-fit';
import { layoutConflict } from './layout-service-core';
import type { PartyRecordV1 } from './record';

/**
 * ─── LANDMARK: SCENE PATCH LAYOUT ─────────────────────────────────────────
 * Раскладка сцены в локации проверяется только для PATCH, который может её
 * затронуть (`grid`, `background`, `portals`): содержимое вроде токенов и
 * инициативы не должно читать все сцены. Вызывающий уже убедился, что сцена
 * в локации и поля раскладочные, и передал прочитанные сцены.
 *
 * Смена `grid.cols/rows` в локации авто-фитит холст и соседей; если места
 * нет — `409 layout_conflict resize_no_space`. Итоговая раскладка проверяется
 * до записи так же строго, как при чтении.
 */
export function validateScenePatchLayout(input: {
  current: PartyRecordV1;
  existing: SceneRecord;
  record: SceneRecord;
  patch: ScenePatch;
  layoutScenes: readonly SceneRecord[];
}): PartyLocationRecord | null {
  const { current, existing, record, patch, layoutScenes } = input;
  let fittedLocation: PartyLocationRecord | null = null;
  let locations = current.locations;
  const gridResized =
    patch.grid !== undefined &&
    (patch.grid.cols !== existing.grid.cols ||
      patch.grid.rows !== existing.grid.rows);
  if (gridResized) {
    const location = current.locations.find(
      (item) => item.id === existing.locationId,
    );
    // Пропавшую локацию не чиним: ссылку уже проверил getPartyLayout,
    // остальное поймает validateSceneLayout ниже.
    if (location) {
      const outcome = autoFitSceneResize({
        location: { cols: location.cols, rows: location.rows },
        placements: location.scenes,
        scenes: layoutScenes,
        resizedSceneId: record.id,
        nextGrid: record.grid,
      });
      if (outcome !== null && outcome.fit === null) {
        throw layoutConflict({
          code: 'resize_no_space',
          message: `Resized scene ${record.id} does not fit location ${location.id} within the auto-fit limit.`,
          sceneId: record.id,
          locationId: location.id,
        });
      }
      if (outcome !== null && outcome.fit.changed) {
        const nextLocation: PartyLocationRecord = {
          ...location,
          cols: outcome.fit.location.cols,
          rows: outcome.fit.location.rows,
          scenes: outcome.fit.location.placements,
          updatedAt: record.updatedAt,
        };
        fittedLocation = nextLocation;
        locations = current.locations.map((item) =>
          item.id === nextLocation.id ? nextLocation : item,
        );
      }
    }
  }
  const problem = validateSceneLayout({
    chapters: current.chapters,
    locations,
    scenes: layoutScenes.map((scene) => {
      const item = scene.id === record.id ? record : scene;
      return {
        id: item.id,
        grid: item.grid,
        background: item.background,
        ...(item.chapterId === undefined ? {} : { chapterId: item.chapterId }),
        ...(item.locationId === undefined
          ? {}
          : { locationId: item.locationId }),
        ...(item.portals === undefined ? {} : { portals: item.portals }),
      };
    }),
  });
  if (problem) throw layoutConflict(problem);
  return fittedLocation;
}
