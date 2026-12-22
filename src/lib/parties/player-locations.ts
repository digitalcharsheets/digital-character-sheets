import type {
  PlayerLocationSceneView,
  PlayerLocationSummaryView,
  PlayerLocationView,
} from '@/lib/scene';
import { isLocationId } from '@/lib/storage/shared';

import type { PartyRecordV1 } from './record';
import { memberIdsOf } from './scenes-policy';
import { readSceneFile } from './scenes-store';

/**
 * ─── LANDMARK: PLAYER LOCATIONS ───────────────────────────────────────────
 * Локации, открытые игрокам (флаг `visibleToPlayers`, party v5): сводка для
 * вкладки «Сцены» и композитная карта всех сцен локации. Клиенту уходят
 * только примитивы сцен (без токенов, порталов, инициативы и uid), поэтому
 * allowlist не зависит от того, открыта ли отдельная сцена.
 *
 * Видимость локации — отдельный флаг, а не производная от сцен: мастер может
 * показать карту локации, не открывая отдельные сцены в списке, и наоборот.
 * Скрытая локация отвечает тем же `null`, что и несуществующая.
 */
export function listPlayerVisibleLocations(
  party: PartyRecordV1,
): PlayerLocationSummaryView[] {
  return party.locations
    .filter((location) => location.visibleToPlayers)
    .sort((left, right) => left.order - right.order)
    .map((location) => ({
      id: location.id,
      name: location.name,
      cols: location.cols,
      rows: location.rows,
      grid: { ...location.grid },
      background: location.background,
      sceneCount: location.scenes.length,
    }));
}

export async function readPlayerVisibleLocation(
  party: PartyRecordV1,
  locationId: string,
): Promise<PlayerLocationView | null> {
  if (!isLocationId(locationId)) return null;
  const location = party.locations.find(
    (candidate) => candidate.id === locationId && candidate.visibleToPlayers,
  );
  if (!location) return null;
  const memberIds = memberIdsOf(party);
  const scenes: PlayerLocationSceneView[] = [];
  for (const placement of location.scenes) {
    const scene = await readSceneFile(party.id, placement.sceneId, memberIds);
    if (!scene) continue;
    // Запись уже нормализована при чтении с диска; клиенту — копии без
    // ссылок на кэш и без токенов/порталов.
    const primitives = scene.primitives.map((primitive) => ({ ...primitive }));
    scenes.push({
      id: scene.id,
      name: scene.name,
      x: placement.x,
      y: placement.y,
      grid: { ...scene.grid },
      background: scene.background,
      texture: scene.texture,
      primitives,
    });
  }
  return {
    id: location.id,
    name: location.name,
    cols: location.cols,
    rows: location.rows,
    grid: { ...location.grid },
    background: location.background,
    scenes,
  };
}
