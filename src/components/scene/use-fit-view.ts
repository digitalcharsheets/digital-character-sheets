'use client';

import { useEffect, useState } from 'react';

import {
  unionFitBounds,
  type FitBounds,
  type SceneFitOptions,
} from '@/lib/scene';

interface FitFrameState {
  key: string;
  bounds: FitBounds | null;
}

function sameBounds(a: FitBounds | null, b: FitBounds | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.minX === b.minX &&
    a.minY === b.minY &&
    a.maxX === b.maxX &&
    a.maxY === b.maxY
  );
}

/**
 * ─── LANDMARK: SCENE FIT FRAME ─────────────────────────────────────────────
 * Гибридный кадр авто-масштаба: статика задаёт базовый кадр, токены
 * расширяют его, если выходят, и не сжимают до смены сцены или статики.
 * Сброс — по `key` (id сцены + подпись статических bounds), а не по `rev`:
 * иначе каждый сдвиг токена возвращал бы кадр к статике и карта «дышала» бы
 * в бою, а после выхода токена за край кадр бы прыгал обратно.
 *
 * Кадр считается прямо в рендере (в том числе при SSR), поэтому первый кадр
 * уже правильный; расширенный кадр запоминается состоянием после коммита и
 * переживает возврат токена внутрь. `unionFitBounds` возвращает прежний
 * объект, пока токены внутри него, поэтому лишних обновлений нет. При
 * `fit !== 'content'` состояние сбрасывается и хук возвращает `null` — рендер
 * остаётся на полной сетке.
 */
export function useSceneFitFrame(
  key: string,
  staticBounds: FitBounds | null,
  dynamicBounds: FitBounds | null,
  options: SceneFitOptions = {},
): FitBounds | null {
  // Ленивая инициализация тем же кадром, что вернёт первый рендер: иначе
  // эффект ниже вызвал бы лишний перерендер на каждом монтировании (а на ТВ
  // и в превью это полная пересборка SVG).
  const [stored, setStored] = useState<FitFrameState | null>(() => {
    if (options.fit !== 'content') return null;
    if (staticBounds === null && dynamicBounds === null) {
      return { key, bounds: null };
    }
    return { key, bounds: unionFitBounds(staticBounds, dynamicBounds) };
  });
  const active = options.fit === 'content';
  // Пустой контент (нет ни статики, ни токенов) — fallback на полную сетку:
  // даже если раньше кадр был расширен токеном, без единого объекта кадр
  // сбрасывается, чтобы не показывать пустое поле вокруг исчезнувшего токена.
  const hasContent = staticBounds !== null || dynamicBounds !== null;
  const previous =
    active && hasContent && stored?.key === key ? stored.bounds : null;
  const frame =
    active && hasContent
      ? unionFitBounds(previous, staticBounds, dynamicBounds)
      : null;
  useEffect(() => {
    // Смена режима кадра на `grid` состояние не чистит: при возврате к
    // `content` на том же экземпляре кадр продолжает расширенный (сброс —
    // только по смене сцены/статики). В реальных поверхностях режим кадра
    // при монтировании постоянен.
    if (active && (stored?.key !== key || !sameBounds(stored.bounds, frame))) {
      setStored({ key, bounds: frame });
    }
  }, [active, frame, key, stored]);
  return frame;
}
