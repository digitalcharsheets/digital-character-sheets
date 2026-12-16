import type { LayoutProblem, LayoutProblemCode } from './layout';

/**
 * Порталы сцены (v5) в раскладке стола: проверка «цель существует, не сама
 * сцена и в той же локации». Вынесено из `layout.ts`, чтобы валидатор
 * раскладки и сервис сцен использовали одну функцию без дублирования.
 */

/** Код относится к порталам: нужен экспорту, чтобы отличить `broken_portal`. */
export function isPortalProblemCode(code: LayoutProblemCode): boolean {
  return code.startsWith('portal_');
}

/** Минимум сцены для проверки порталов: id, локация и сами переходы. */
export interface PortalLayoutScene {
  id: string;
  locationId?: string;
  portals?: readonly { id: string; targetSceneId: string }[];
}

function portalProblem(
  code: LayoutProblemCode,
  message: string,
  refs: {
    sceneId?: string;
    locationId?: string;
    portalId?: string;
    targetSceneId?: string;
  },
): LayoutProblem {
  const result: LayoutProblem = { code, message };
  if (refs.sceneId !== undefined) result.sceneId = refs.sceneId;
  if (refs.locationId !== undefined) result.locationId = refs.locationId;
  if (refs.portalId !== undefined) result.portalId = refs.portalId;
  if (refs.targetSceneId !== undefined) {
    result.targetSceneId = refs.targetSceneId;
  }
  return result;
}

/**
 * Проверить порталы одной сцены относительно остальных: источник в локации,
 * цель существует, не равна источнику и лежит в той же локации. Чистая
 * функция — её же вызывает сервис сцен при PATCH, чтобы вернуть
 * `409 layout_conflict` с конкретным кодом до записи.
 */
export function validateScenePortals(
  source: PortalLayoutScene,
  scenesById: ReadonlyMap<string, { id: string; locationId?: string }>,
): LayoutProblem | null {
  const portals = source.portals ?? [];
  if (portals.length === 0) return null;
  const first = portals[0];
  if (source.locationId === undefined) {
    return portalProblem(
      'portal_on_non_location',
      `Scene ${source.id} has portals but is not in a location.`,
      {
        sceneId: source.id,
        portalId: first.id,
        targetSceneId: first.targetSceneId,
      },
    );
  }
  for (const portal of portals) {
    if (portal.targetSceneId === source.id) {
      return portalProblem(
        'portal_target_self',
        `Scene ${source.id} portal ${portal.id} targets the scene itself.`,
        {
          sceneId: source.id,
          locationId: source.locationId,
          portalId: portal.id,
          targetSceneId: portal.targetSceneId,
        },
      );
    }
    const target = scenesById.get(portal.targetSceneId);
    if (!target) {
      return portalProblem(
        'portal_target_unknown',
        `Scene ${source.id} portal ${portal.id} targets unknown scene ${portal.targetSceneId}.`,
        {
          sceneId: source.id,
          locationId: source.locationId,
          portalId: portal.id,
          targetSceneId: portal.targetSceneId,
        },
      );
    }
    if (target.locationId !== source.locationId) {
      return portalProblem(
        'portal_target_mismatch',
        `Scene ${source.id} portal ${portal.id} targets ${portal.targetSceneId} outside location ${source.locationId}.`,
        {
          sceneId: source.id,
          locationId: source.locationId,
          portalId: portal.id,
          targetSceneId: portal.targetSceneId,
        },
      );
    }
  }
  return null;
}
