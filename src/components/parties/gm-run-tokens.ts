import type { SceneListData } from '@/components/scene/scene-client';
import { avatarColor } from '@/lib/avatar';
import type { TranslationKey } from '@/lib/i18n';
import {
  clampScenePoint,
  SCENE_PALETTE,
  snapCell,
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
  const maxX = Math.max(0, grid.cols - size);
  const maxY = Math.max(0, grid.rows - size);
  const snap = (value: number, max: number) =>
    Math.min(max, Math.max(0, snapCell(Number.isFinite(value) ? value : 0)));
  return { x: snap(x, maxX), y: snap(y, maxY) };
}

function overlaps(
  scene: SceneRecord,
  x: number,
  y: number,
  size: number,
): boolean {
  return scene.tokens.some(
    (token) =>
      x < token.x + token.size &&
      x + size > token.x &&
      y < token.y + token.size &&
      y + size > token.y,
  );
}

/**
 * Свободная клетка ближе всего к центру сцены: новый PC-токен не встаёт
 * поверх врагов и не прыгает в угол. Полный перебор детерминирован, поэтому
 * один и тот же сид даёт одну и ту же позицию.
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
  for (let y = 0; y <= scene.grid.rows - size; y += 1) {
    for (let x = 0; x <= scene.grid.cols - size; x += 1) {
      if (overlaps(scene, x, y, size)) continue;
      const distance = (x - center.x) ** 2 + (y - center.y) ** 2;
      if (distance < bestDistance) {
        best = { x, y };
        bestDistance = distance;
      }
    }
  }
  return best ?? clampScenePoint(center, scene.grid);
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
