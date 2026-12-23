import type { SceneListData } from '@/components/scene/scene-client';
import { avatarColor } from '@/lib/avatar';
import type { TranslationKey } from '@/lib/i18n';
import {
  clampScenePoint,
  clampTokenLocation,
  findNearestTokenPlacement,
  SCENE_PALETTE,
  tokenPlacementAvailable,
  type SceneGrid,
  type ScenePoint,
  type ScenePortal,
  type SceneRecord,
  type SceneToken,
} from '@/lib/scene';

/**
 * ─── LANDMARK: GM RUN TOKENS ──────────────────────────────────────────────
 * Чистые помощники экрана ведения: позиция токена в пределах сетки (включая
 * размер), свободная клетка для нового PC-токена и проверка цели перехода.
 * Вынесены из хука и панелей, чтобы правила границ не разъезжались между
 * drag-ом, числовыми полями и добавлением игрока.
 */

/** Цвет точки токена в панели — тот же, что у кружка на карте. */
export function tokenDotColor(
  token: SceneToken,
  memberColors: Record<string, string>,
): string {
  if (token.kind === 'pc') {
    return (
      (token.memberId ? memberColors[token.memberId] : undefined) ??
      avatarColor(token.memberId ?? token.label)
    );
  }
  return token.kind === 'enemy' ? SCENE_PALETTE.enemy : SCENE_PALETTE.npc;
}

/** Позиция токена с учётом его размера: `x + size` не выходит за сетку. */
export function clampTokenPosition(
  grid: SceneGrid,
  size: SceneToken['size'],
  x: number,
  y: number,
): ScenePoint {
  return clampTokenLocation(grid, size, x, y);
}

/**
 * Свободная позиция ближе всего к центру сцены: новый PC-токен не встаёт
 * поверх врагов, на стену и не прыгает в угол. Шаг — четверть клетки (0.25),
 * полный перебор детерминирован, поэтому один и тот же сид даёт одну и ту же
 * позицию.
 */
export function findFreeTokenSpot(
  scene: SceneRecord,
  size: SceneToken['size'] = 1,
): ScenePoint {
  const center = {
    x: (scene.grid.cols - size) / 2,
    y: (scene.grid.rows - size) / 2,
  };
  let best: ScenePoint | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  const maxX = scene.grid.cols - size;
  const maxY = scene.grid.rows - size;
  for (let y = 0; y <= maxY + 1e-6; y += 0.25) {
    for (let x = 0; x <= maxX + 1e-6; x += 0.25) {
      if (
        !tokenPlacementAvailable(scene, size, x, y, { respectTokens: true })
      ) {
        continue;
      }
      const distance = (x - center.x) ** 2 + (y - center.y) ** 2;
      if (
        distance < bestDistance - 1e-9 ||
        (Math.abs(distance - bestDistance) <= 1e-9 &&
          best !== null &&
          (y < best.y || (y === best.y && x < best.x)))
      ) {
        best = { x, y };
        bestDistance = distance;
      }
    }
  }
  // Если всё занято токенами/стенами — ближайшее место только по стенам
  // (наложение на токены допустимо, на стену — нет).
  return (
    best ??
    findNearestTokenPlacement(scene, size, center) ??
    clampScenePoint(center, scene.grid)
  );
}

/**
 * Почему переход нельзя запустить. Сервер не даёт сохранить такие порталы,
 * но сцена могла устареть в списке или прийти из старого файла — ведение
 * проверяет цель само и не переключает ТВ на чужую/несуществующую сцену.
 */
export type PortalProblem = 'missing' | 'mismatch' | 'self' | 'non_location';

export function portalProblem(
  scene: SceneRecord,
  list: SceneListData,
  portal: ScenePortal,
): PortalProblem | null {
  if (!scene.locationId) return 'non_location';
  const target = list.scenes.find((item) => item.id === portal.targetSceneId);
  if (!target) return 'missing';
  if (target.id === scene.id) return 'self';
  if (target.locationId !== scene.locationId) return 'mismatch';
  return null;
}

export function portalProblemKey(problem: PortalProblem): TranslationKey {
  if (problem === 'missing') return 'scenes.portalTargetMissing';
  if (problem === 'mismatch') return 'scenes.portalTargetMismatch';
  if (problem === 'self') return 'scenes.portalTargetSelf';
  return 'scenes.portalOnNonLocation';
}
