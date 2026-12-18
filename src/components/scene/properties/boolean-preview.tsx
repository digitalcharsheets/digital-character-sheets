'use client';

import { useMemo } from 'react';

import { useTranslation } from '@/context/language-context';
import {
  booleanOperation,
  primitiveBounds,
  SCENE_CELL_PX,
  toRenderModelFromRecord,
  type SceneRecord,
} from '@/lib/scene';

import { SceneSvg } from '../scene-svg';

/**
 * ─── LANDMARK: BOOLEAN PREVIEW ────────────────────────────────────────────
 * Превью результата «Объединить/Вычесть» до применения. Мастер должен
 * видеть, какая фигура выбрана базой и что останется после вычитания:
 * раньше «Вычесть» молча брало нижнюю фигуру, и круглая часть «пропадала».
 *
 * Превью считается теми же чистыми операциями, что и применение, и рисуется
 * тем же плоским `SceneSvg`, поэтому картинка совпадает с результатом.
 * Выделение сюда не передаётся: рамки выбора не часть будущей сцены.
 */

export type BooleanKind = 'merge' | 'subtract';

const PREVIEW_TEST_IDS: Record<BooleanKind, string> = {
  merge: 'boolean-preview-merge',
  subtract: 'boolean-preview-subtract',
};

const PREVIEW_LABEL_KEYS = {
  merge: 'scenes.booleanPreviewMerge',
  subtract: 'scenes.booleanPreviewSubtract',
} as const;

/**
 * Результат операции над выбранными фигурами; `null` — операция невозможна
 * (невалидные операнды, геометрический отказ или превышение лимитов).
 * Считается тем же rich API, что и применение (`booleanOperation`), поэтому
 * превью и результат совпадают; причина отказа в превью не показывается —
 * её объясняет тост при применении.
 */
export function computeBooleanResult(
  scene: SceneRecord,
  kind: BooleanKind,
  baseId: string,
  selectedIds: string[],
): SceneRecord | null {
  const result = booleanOperation(scene, {
    kind,
    ids: selectedIds,
    ...(kind === 'subtract' ? { baseId } : {}),
  });
  return result.ok ? result.scene : null;
}

/**
 * Считает оба превью (merge и subtract) один раз на изменение входа. Хук
 * принимает строковый ключ выделения, а не массив: массивы пересобираются на
 * каждом рендере панели, и `useMemo` по ним не экономил бы ничего. Возвращает
 * `null`, когда булева панель неактуальна (меньше двух фигур или нет
 * замкнутых операндов).
 */
export function useBooleanPreviewResults(
  scene: SceneRecord,
  baseId: string,
  closedIdsKey: string,
  enabled: boolean,
): { merge: SceneRecord | null; subtract: SceneRecord | null } | null {
  return useMemo(() => {
    if (!enabled || closedIdsKey === '') return null;
    const ids = closedIdsKey.split(',');
    return {
      merge: computeBooleanResult(scene, 'merge', baseId, ids),
      subtract: computeBooleanResult(scene, 'subtract', baseId, ids),
    };
  }, [scene, baseId, closedIdsKey, enabled]);
}

/**
 * Только новые фигуры результата (`polygon`, `arc`, `ellipse` или `path`
 * точного CSG): превью показывает границу изменяемого элемента, а не
 * всю сцену с токенами и чужими фигурами. Пустой список — операция ничего не
 * оставила (или взаимно поглотила выбранные фигуры).
 */
export function booleanResultPrimitives(
  scene: SceneRecord,
  result: SceneRecord | null,
) {
  if (!result) return [];
  const before = new Set(scene.primitives.map((primitive) => primitive.id));
  return result.primitives.filter((primitive) => !before.has(primitive.id));
}

/** ViewBox в пикселях вокруг новых фигур результата с небольшим запасом. */
export function booleanPreviewViewBox(
  result: SceneRecord | null,
): string | null {
  if (!result || result.primitives.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const primitive of result.primitives) {
    const bounds = primitiveBounds(primitive);
    minX = Math.min(minX, bounds.x);
    minY = Math.min(minY, bounds.y);
    maxX = Math.max(maxX, bounds.x + bounds.w);
    maxY = Math.max(maxY, bounds.y + bounds.h);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  const pad = 0.6;
  const width = Math.max(0.5, maxX - minX + pad * 2);
  const height = Math.max(0.5, maxY - minY + pad * 2);
  return `${(minX - pad) * SCENE_CELL_PX} ${(minY - pad) * SCENE_CELL_PX} ${width * SCENE_CELL_PX} ${height * SCENE_CELL_PX}`;
}

/**
 * Пустой ли булев результат. Запись может остаться непустой из-за чужих
 * фигур сцены, поэтому смотрим, появились ли новые фигуры: если нет,
 * выбранные фигуры взаимно поглотились и применять нечего.
 */
export function isEmptyBooleanResult(
  scene: SceneRecord,
  result: SceneRecord | null,
): boolean {
  if (!result) return true;
  const before = new Set(scene.primitives.map((primitive) => primitive.id));
  return !result.primitives.some((primitive) => !before.has(primitive.id));
}

export interface BooleanPreviewProps {
  scene: SceneRecord;
  kind: BooleanKind;
  /** База вычитания; для «Объединить» не используется. */
  baseId: string;
  /** Все выбранные замкнутые фигуры. */
  selectedIds: string[];
  /**
   * Готовый результат операции. Панель считает merge/subtract один раз на
   * изменение входа и передаёт сюда, чтобы не запускать точный CSG трижды за
   * рендер; без пропа превью считает результат само (удобно тестам).
   */
  result?: SceneRecord | null;
}

export function BooleanPreview({
  scene,
  kind,
  baseId,
  selectedIds,
  result: providedResult,
}: BooleanPreviewProps) {
  const { t } = useTranslation();
  // Дорогой точный CSG не пересчитывается на каждый рендер: пока сцена,
  // выделение и база те же, результат берётся из кэша (или готовый с панели).
  const result = useMemo(
    () =>
      providedResult !== undefined
        ? providedResult
        : computeBooleanResult(scene, kind, baseId, selectedIds),
    [providedResult, scene, kind, baseId, selectedIds],
  );
  const created = booleanResultPrimitives(scene, result);
  const empty = created.length === 0;
  // Превью — только результат операции в обрезке по его границам: чужие
  // фигуры и токены сцены не отвлекают и не уменьшают изменяемый элемент.
  const previewScene = result ? { ...result, primitives: created } : null;
  const viewBox = booleanPreviewViewBox(previewScene);
  const label = t(PREVIEW_LABEL_KEYS[kind]);
  const emptyLabel = t('scenes.booleanPreviewEmpty');

  return (
    <figure
      data-testid={PREVIEW_TEST_IDS[kind]}
      data-kind={kind}
      data-empty={empty ? 'true' : undefined}
      data-base-id={kind === 'subtract' ? baseId : undefined}
      aria-label={empty ? `${label}: ${emptyLabel}` : label}
      className="pointer-events-none m-0 min-w-0"
    >
      <figcaption className="text-muted-foreground mb-1 text-xs font-medium">
        {label}
      </figcaption>
      <div className="bg-muted/40 flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-md border">
        {empty || !result || !viewBox ? (
          <p className="text-muted-foreground px-2 text-center text-xs">
            {emptyLabel}
          </p>
        ) : (
          <SceneSvg
            scene={toRenderModelFromRecord(previewScene ?? result)}
            cropViewBox={viewBox}
          />
        )}
      </div>
    </figure>
  );
}
