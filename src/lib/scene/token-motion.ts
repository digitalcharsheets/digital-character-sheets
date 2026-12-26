import { isoProject } from './diorama-world';
import type { SceneTokenSize } from './model';
import { SCENE_CELL_PX } from './palette';
import type { SceneRenderToken } from './render-model';

/**
 * ─── LANDMARK: TOKEN MOTION ────────────────────────────────────────────────
 * Контракт движения токенов для рендереров и чистые помощники смещения.
 * Данные сцены сюда не пишутся: токен рисуется в конечной позиции payload,
 * а анимация лишь временно возвращает его к старой точке через transform.
 * Поэтому длительность зависит только от расстояния между центрами, а сам
 * start-offset считается по старой клетке и старому размеру.
 *
 * Поток движения идёт через `TokenMotionSource`: рендерер подписывается и
 * получает батчи, но не перерисовывается от них. Так `React.memo` и проекция
 * диорамы не зависят от анимации.
 */

export const TOKEN_MOTION_MIN_MS = 180;
export const TOKEN_MOTION_MAX_MS = 320;
const TOKEN_MOTION_MS_PER_CELL = 35;

export interface TokenMotionPoint {
  readonly x: number;
  readonly y: number;
}

export interface TokenMotionSpec {
  readonly tokenId: string;
  /** Позиция и размер токена в предыдущем payload. */
  readonly fromX: number;
  readonly fromY: number;
  readonly fromSize: SceneTokenSize;
  readonly durationMs: number;
}

export interface SceneTokenMotion {
  readonly tokens: readonly TokenMotionSpec[];
  /**
   * Сбросить все активные анимации до применения списка. Нужен при смене
   * сцены/вида и ресинке: переносить токен между разными кадрами нельзя.
   */
  readonly reset?: boolean;
}

/**
 * Источник батчей движения. Подписчик получает уже готовый снимок и сам
 * решает, что делать; у подписки нет начального снимка, потому что первый
 * кадр — снапшот без движения.
 */
export interface TokenMotionSource {
  subscribe(listener: (motion: SceneTokenMotion) => void): () => void;
}

export interface TokenMotionStore extends TokenMotionSource {
  publish(motion: SceneTokenMotion): void;
}

export function createTokenMotionStore(): TokenMotionStore {
  const listeners = new Set<(motion: SceneTokenMotion) => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish(motion) {
      for (const listener of [...listeners]) listener(motion);
    },
  };
}

/** Длительность переезда: линейный рост от расстояния с потолком 320 мс. */
export function tokenMotionDurationMs(distanceCells: number): number {
  if (!Number.isFinite(distanceCells) || distanceCells <= 0) {
    return TOKEN_MOTION_MIN_MS;
  }
  return Math.round(
    Math.min(
      TOKEN_MOTION_MAX_MS,
      TOKEN_MOTION_MIN_MS + distanceCells * TOKEN_MOTION_MS_PER_CELL,
    ),
  );
}

function center(token: {
  x: number;
  y: number;
  size: SceneTokenSize;
}): TokenMotionPoint {
  return { x: token.x + token.size / 2, y: token.y + token.size / 2 };
}

/**
 * Смещение старой позиции относительно новой для плоской и скошенной карты.
 * Обе используют одни клеточные координаты; скос применяется ко всей группе
 * сцены, поэтому внутри неё смещение остаётся клеточным.
 */
export function flatTokenMotionOffset(
  spec: TokenMotionSpec,
  token: Pick<SceneRenderToken, 'x' | 'y' | 'size'>,
): TokenMotionPoint {
  const from = center({ x: spec.fromX, y: spec.fromY, size: spec.fromSize });
  const to = center(token);
  return {
    x: (from.x - to.x) * SCENE_CELL_PX,
    y: (from.y - to.y) * SCENE_CELL_PX,
  };
}

/**
 * Смещение для диорамы: токен стоит в изометрии, поэтому разница клеток
 * переводится через `isoProject`, а не умножается на размер клетки.
 */
export function dioramaTokenMotionOffset(
  spec: TokenMotionSpec,
  token: Pick<SceneRenderToken, 'x' | 'y' | 'size'>,
): TokenMotionPoint {
  const from = center({ x: spec.fromX, y: spec.fromY, size: spec.fromSize });
  const to = center(token);
  const projectedFrom = isoProject(from.x, from.y);
  const projectedTo = isoProject(to.x, to.y);
  return {
    x: projectedFrom.x - projectedTo.x,
    y: projectedFrom.y - projectedTo.y,
  };
}

/** Системная настройка движения; в окружении без `matchMedia` — без анимации. */
export function prefersReducedMotion(): boolean {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
