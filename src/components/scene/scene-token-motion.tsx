'use client';

import { useRef, type RefObject } from 'react';

import { useIsomorphicLayoutEffect } from '@/hooks/use-isomorphic-layout-effect';
import {
  dioramaTokenMotionOffset,
  flatTokenMotionOffset,
  prefersReducedMotion,
  type SceneRenderToken,
  type SceneTokenMotion,
  type TokenMotionSource,
  type TokenMotionSpec,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TOKEN MOTION RUNNER ──────────────────────────────────
 * Применяет батчи движения к уже отрисованному SVG через WAAPI. Компонент
 * ничего не рисует и не перерисовывает рендерер: он подписан на источник и
 * меняет только transform элементов до конца анимации. Поэтому движение не
 * попадает в React-кадры и не заставляет `dioramaObjects` пересобираться.
 *
 * Подписчиком считается сам рендерер сцены (`SceneSvg`/`DioramaSvg`); в
 * редакторе и превью источник не передают, и компонент не монтируется.
 */

const MOTION_ATTRIBUTES = [
  'data-token-id',
  'data-ghost-token-id',
  'data-token-label-for',
  'data-leader-for',
] as const;

type MotionMode = 'flat' | 'diorama';

interface RunningMotion {
  readonly animations: Animation[];
  readonly elements: Element[];
  readonly start: { readonly x: number; readonly y: number };
}

function cancelRun(run: RunningMotion): void {
  for (const animation of run.animations) animation.cancel();
}

function attributeSelector(name: string, value: string): string {
  const escaped = value.replace(/["\\]/gu, '\\$&');
  return `[${name}="${escaped}"]`;
}

function motionElements(svg: SVGSVGElement, tokenId: string): Element[] {
  const selector = MOTION_ATTRIBUTES.map((name) =>
    attributeSelector(name, tokenId),
  ).join(', ');
  return Array.from(svg.querySelectorAll(selector));
}

/** Разбор матрицы вычисленного transform для точного продолжения анимации. */
function parseTranslate(transform: string): { x: number; y: number } | null {
  const matrix = /^matrix\(([^)]+)\)$/u.exec(transform);
  if (matrix) {
    const values = matrix[1]
      .split(',')
      .map((value) => Number.parseFloat(value.trim()));
    if (
      values.length >= 6 &&
      Number.isFinite(values[4]) &&
      Number.isFinite(values[5])
    ) {
      return { x: values[4], y: values[5] };
    }
    return null;
  }
  const matrix3d = /^matrix3d\(([^)]+)\)$/u.exec(transform);
  if (matrix3d) {
    const values = matrix3d[1]
      .split(',')
      .map((value) => Number.parseFloat(value.trim()));
    if (
      values.length >= 16 &&
      Number.isFinite(values[12]) &&
      Number.isFinite(values[13])
    ) {
      return { x: values[12], y: values[13] };
    }
  }
  return null;
}

function computedTranslate(element: Element): { x: number; y: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const transform = window.getComputedStyle(element).transform;
    if (!transform) return null;
    if (transform === 'none') return { x: 0, y: 0 };
    return parseTranslate(transform);
  } catch {
    return null;
  }
}

/**
 * Текущее смещение уже идущей анимации. Сначала читаем вычисленный transform
 * (он точно учитывает easing), а если элемента уже нет или стиль не дал
 * матрицы — восстанавливаем прогресс по таймингу. Второй путь нужен при
 * смене слоя (regular/focused/ghost) и в jsdom-тестах.
 */
function runningOffset(run: RunningMotion): { x: number; y: number } {
  for (const element of run.elements) {
    if (!element.isConnected) continue;
    const offset = computedTranslate(element);
    if (offset) return offset;
  }
  const animation = run.animations[0];
  const progress = animation?.effect?.getComputedTiming?.().progress;
  if (typeof progress === 'number' && Number.isFinite(progress)) {
    const remaining = 1 - Math.min(1, Math.max(0, progress));
    return { x: run.start.x * remaining, y: run.start.y * remaining };
  }
  return { x: 0, y: 0 };
}

function hasOffset(offset: { x: number; y: number }): boolean {
  return Math.abs(offset.x) > 0.005 || Math.abs(offset.y) > 0.005;
}

function offsetFor(
  mode: MotionMode,
  spec: TokenMotionSpec,
  token: SceneRenderToken,
): { x: number; y: number } {
  return mode === 'diorama'
    ? dioramaTokenMotionOffset(spec, token)
    : flatTokenMotionOffset(spec, token);
}

export function TokenMotionRunner({
  source,
  svgRef,
  tokens,
  mode,
}: {
  source: TokenMotionSource;
  svgRef: RefObject<SVGSVGElement | null>;
  tokens: readonly SceneRenderToken[];
  mode: MotionMode;
}) {
  const activeRef = useRef<Map<string, RunningMotion>>(new Map());
  const tokensRef = useRef(tokens);

  const cancelAll = () => {
    for (const run of activeRef.current.values()) cancelRun(run);
    activeRef.current.clear();
  };

  // Новый payload меняет массив токенов, но не должен обрывать уже идущие
  // переезды. Отменяем только исчезнувшие токены; остальные продолжают путь.
  useIsomorphicLayoutEffect(() => {
    tokensRef.current = tokens;
    const currentIds = new Set(tokens.map((token) => token.id));
    for (const [tokenId, run] of activeRef.current) {
      if (currentIds.has(tokenId)) continue;
      cancelRun(run);
      activeRef.current.delete(tokenId);
    }
  }, [tokens]);

  useIsomorphicLayoutEffect(() => {
    let mounted = true;

    const startMotion = (
      spec: TokenMotionSpec,
      elements: Element[],
      start: { x: number; y: number },
    ) => {
      const animations: Animation[] = [];
      for (const element of elements) {
        if (typeof element.animate !== 'function') continue;
        animations.push(
          element.animate(
            [
              {
                transform: `translate(${start.x}px, ${start.y}px)`,
              },
              { transform: 'translate(0px, 0px)' },
            ],
            {
              duration: spec.durationMs,
              easing: 'ease-out',
              fill: 'none',
            },
          ),
        );
      }
      if (animations.length === 0) return;
      const run: RunningMotion = { animations, elements, start };
      activeRef.current.set(spec.tokenId, run);
      if (animations.every((animation) => Boolean(animation.finished))) {
        void Promise.all(animations.map((animation) => animation.finished))
          .then(() => {
            if (activeRef.current.get(spec.tokenId) === run) {
              activeRef.current.delete(spec.tokenId);
            }
          })
          .catch(() => undefined);
      }
    };

    const apply = (motion: SceneTokenMotion) => {
      if (!mounted) return;
      if (prefersReducedMotion()) {
        cancelAll();
        return;
      }
      if (motion.reset) cancelAll();

      // `<svg>` — родитель раннера, его ref ещё может быть не привязан в
      // момент подписки на первом коммите; читаем элемент в момент батча.
      const svg = svgRef.current;
      if (!svg) return;
      const tokenById = new Map(
        tokensRef.current.map((token) => [token.id, token]),
      );
      for (const spec of motion.tokens) {
        const active = activeRef.current.get(spec.tokenId);
        let inherited = { x: 0, y: 0 };
        if (active) {
          inherited = runningOffset(active);
          cancelRun(active);
          activeRef.current.delete(spec.tokenId);
        }
        const token = tokenById.get(spec.tokenId);
        if (!token) continue;
        const elements = motionElements(svg, spec.tokenId);
        if (elements.length === 0) continue;
        const offset = offsetFor(mode, spec, token);
        const start = {
          x: offset.x + inherited.x,
          y: offset.y + inherited.y,
        };
        if (!hasOffset(start)) continue;
        startMotion(spec, elements, start);
      }
    };

    const unsubscribe = source.subscribe(apply);
    return () => {
      mounted = false;
      unsubscribe();
      cancelAll();
    };
  }, [source, mode, svgRef]);

  return null;
}
