'use client';

import { useTranslation } from '@/context/language-context';
import {
  mergePrimitives,
  subtractFromPrimitives,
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

/** Результат операции над выбранными фигурами; `null` — операция невозможна. */
export function computeBooleanResult(
  scene: SceneRecord,
  kind: BooleanKind,
  baseId: string,
  selectedIds: string[],
): SceneRecord | null {
  return kind === 'merge'
    ? mergePrimitives(scene, selectedIds)
    : subtractFromPrimitives(scene, baseId, selectedIds);
}

/**
 * Пустой ли булев результат. Запись может остаться непустой из-за чужих
 * фигур сцены, поэтому смотрим, появились ли новые полигоны: если нет,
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
}

export function BooleanPreview({
  scene,
  kind,
  baseId,
  selectedIds,
}: BooleanPreviewProps) {
  const { t } = useTranslation();
  const result = computeBooleanResult(scene, kind, baseId, selectedIds);
  const empty = isEmptyBooleanResult(scene, result);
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
        {empty || !result ? (
          <p className="text-muted-foreground px-2 text-center text-xs">
            {emptyLabel}
          </p>
        ) : (
          <SceneSvg scene={toRenderModelFromRecord(result)} />
        )}
      </div>
    </figure>
  );
}
