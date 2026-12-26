import type { DisplaySceneView, DisplayViewMode } from '@/lib/parties/shared';
import {
  tokenMotionDurationMs,
  type SceneTokenMotion,
  type SceneTokenSize,
  type TokenMotionSpec,
} from '@/lib/scene';

/**
 * ─── LANDMARK: DISPLAY TOKEN MOTION PLAN ──────────────────────────────────
 * Чистый diff двух публичных снимков сцены. Движение — только презентация:
 * здесь нет DOM, таймеров и записи в сцену. На вход идут предыдущие и новые
 * позиции видимых токенов, id сцены и вид; на выходе — список переездов или
 * сигнал сброса, когда кадр сменился и переносить токены нельзя.
 *
 * Первый кадр, ресинк, смена сцены/вида и `reduced-motion` дают сброс.
 * Двигаются только токены, представленные в обоих снимках и изменившие x/y:
 * служебные обновления (HP, размер, `rev`) движения не запускают.
 */

export interface DisplayMotionToken {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly size: SceneTokenSize;
}

export interface DisplayMotionSnapshot {
  readonly sceneId: string | null;
  readonly view: DisplayViewMode;
  readonly tokens: readonly DisplayMotionToken[];
}

export interface DisplayMotionOptions {
  /** Первый кадр, возврат видимости/reconnect — не анимировать. */
  readonly snapshot?: boolean;
  /** Системное `prefers-reduced-motion: reduce`. */
  readonly reducedMotion?: boolean;
}

/** Снимок публичной сцены для следующего diff. */
export function displayMotionSnapshot(
  scene: DisplaySceneView | null,
  view: DisplayViewMode,
): DisplayMotionSnapshot {
  return {
    sceneId: scene?.id ?? null,
    view,
    tokens:
      scene?.tokens.map((token) => ({
        id: token.id,
        x: token.x,
        y: token.y,
        size: token.size,
      })) ?? [],
  };
}

export function planDisplayTokenMotion(
  previous: DisplayMotionSnapshot | null,
  next: DisplayMotionSnapshot,
  options: DisplayMotionOptions = {},
): SceneTokenMotion {
  if (
    options.snapshot ||
    options.reducedMotion ||
    !previous ||
    previous.sceneId !== next.sceneId ||
    previous.view !== next.view
  ) {
    return { tokens: [], reset: true };
  }

  const previousById = new Map(
    previous.tokens.map((token) => [token.id, token]),
  );
  const tokens: TokenMotionSpec[] = [];
  for (const token of next.tokens) {
    const before = previousById.get(token.id);
    if (!before) continue;
    // Смена только размера или виталиев — та же точка, а не переезд.
    if (before.x === token.x && before.y === token.y) continue;
    const fromCenterX = before.x + before.size / 2;
    const fromCenterY = before.y + before.size / 2;
    const toCenterX = token.x + token.size / 2;
    const toCenterY = token.y + token.size / 2;
    const distance = Math.hypot(
      toCenterX - fromCenterX,
      toCenterY - fromCenterY,
    );
    tokens.push({
      tokenId: token.id,
      fromX: before.x,
      fromY: before.y,
      fromSize: before.size,
      durationMs: tokenMotionDurationMs(distance),
    });
  }

  return { tokens };
}
