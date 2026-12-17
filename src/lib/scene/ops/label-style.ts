import { SCENE_LIMITS } from '../limits';

/**
 * Стиль новой метки: размер текста (0.5…3) и прозрачность (0.05…1).
 * Вынесен из `makeLabel`, чтобы `ops/edit.ts` не выходил за бюджет строк;
 * значения из тулбара (S/M/L, 100/75/50%) проходят клэмп, как в инспекторе.
 */
export interface LabelStyleOptions {
  size?: number;
  opacity?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function labelStyle(
  size?: number,
  opacity?: number,
): {
  size?: number;
  opacity: number;
} {
  return {
    ...(size === undefined
      ? {}
      : {
          size: clamp(
            Number.isFinite(size) ? Math.round(size * 100) / 100 : 1,
            SCENE_LIMITS.labelSizeMin,
            SCENE_LIMITS.labelSizeMax,
          ),
        }),
    opacity: clamp(
      opacity === undefined || !Number.isFinite(opacity) ? 1 : opacity,
      SCENE_LIMITS.opacityMin,
      SCENE_LIMITS.opacityMax,
    ),
  };
}
