import { isPortalId, isSceneId } from '@/lib/storage/shared';

import { SCENE_LIMITS } from '../limits';
import type { SceneGrid, ScenePortal } from '../model';
import { invalid, isRecord, text } from './fields';

/**
 * Порталы сцены (v5): локальная форма и координаты. Существование цели и
 * совпадение локации проверяет сервис раскладки — сцена не знает соседей.
 */

/**
 * Точка портала: шаг 0.5 проверяется точно (`x * 2` целое), а не через
 * округление: иначе 1.3 прошло бы как «почти 1.5».
 */
function isPortalCoordinate(value: unknown, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= max &&
    Number.isInteger(value * 2)
  );
}

/**
 * Один портал: id `po_…`, цель `sc_…`, точка с шагом 0.5 в пределах сетки и
 * необязательная подпись 1…80 после trim. Неизвестные поля отбрасываются:
 * запись собирается по allowlist.
 */
function normalizePortal(value: unknown, grid: SceneGrid): ScenePortal {
  if (!isRecord(value)) invalid('portal must be an object');
  // Портал — точка перехода, а не фигура: матрица на нём не хранится.
  if (value.matrix !== undefined) {
    invalid('matrix is not allowed for portals');
  }
  if (!isPortalId(value.id)) invalid('portal id is invalid');
  if (!isSceneId(value.targetSceneId)) {
    invalid('portal.targetSceneId is invalid');
  }
  if (!isPortalCoordinate(value.x, grid.cols)) {
    invalid(`portal.x must be snapped inside 0…${grid.cols}`);
  }
  if (!isPortalCoordinate(value.y, grid.rows)) {
    invalid(`portal.y must be snapped inside 0…${grid.rows}`);
  }
  const label =
    value.label === undefined
      ? undefined
      : text(value.label, {
          required: true,
          max: SCENE_LIMITS.labelChars,
          label: 'portal.label',
        });
  return {
    id: value.id,
    targetSceneId: value.targetSceneId,
    x: value.x as number,
    y: value.y as number,
    ...(label === undefined ? {} : { label }),
  };
}

/**
 * Список порталов сцены: не больше `portalsPerScene`, id уникальны, цель не
 * равна самой сцене. Существование цели и совпадение локации — забота
 * сервиса раскладки: сцена не знает соседей и `party.json`.
 */
export function normalizePortals(
  value: unknown,
  grid: SceneGrid,
  sceneId: string,
): ScenePortal[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) invalid('scene.portals must be an array');
  if (value.length > SCENE_LIMITS.portalsPerScene) {
    invalid(`scene.portals is longer than ${SCENE_LIMITS.portalsPerScene}`);
  }
  const ids = new Set<string>();
  const portals: ScenePortal[] = [];
  for (const raw of value) {
    const portal = normalizePortal(raw, grid);
    if (ids.has(portal.id)) invalid('duplicate portal id');
    if (portal.targetSceneId === sceneId) {
      invalid('portal target cannot be the scene itself');
    }
    ids.add(portal.id);
    portals.push(portal);
  }
  return portals;
}

/** Порталы на этапе патча: цель может оказаться самой сценой — это сверит сервис. */
export function parsePortals(value: unknown, grid: SceneGrid): ScenePortal[] {
  if (!Array.isArray(value)) invalid('portals must be an array');
  if (value.length > SCENE_LIMITS.portalsPerScene) {
    invalid(`portals is longer than ${SCENE_LIMITS.portalsPerScene}`);
  }
  const ids = new Set<string>();
  const portals: ScenePortal[] = [];
  for (const raw of value) {
    const portal = normalizePortal(raw, grid);
    if (ids.has(portal.id)) invalid('duplicate portal id');
    ids.add(portal.id);
    portals.push(portal);
  }
  return portals;
}
