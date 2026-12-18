'use client';

import { useCallback, useMemo, useState } from 'react';

import type { SceneSelection } from '@/components/scene/scene-editor-types';
import {
  applyNumericTransform,
  decomposeSceneMatrix,
  hasTransformMatrix,
  resetPrimitiveTransform,
  transformTarget,
  type SceneRecord,
  type TransformFields,
  type TransformTarget,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TRANSFORM HOOK ──────────────────────────────────────
 * Состояние секции «Трансформация»: черновики четырёх полей, применение
 * числовой команды и сброс одиночной фигуры. Один успешный `apply`/`reset`
 * вызывает `onSceneChange` ровно один раз — контроллер получает один снимок
 * undo. Ошибки не меняют сцену и показываются inline-ключом словаря:
 * `scenes.transformInvalid` (поля не числа/вне диапазона) и
 * `scenes.transformOutOfBounds` (пределы матрицы или выход за холст).
 *
 * Черновик привязан к ключу цели (id, матрица, состав группы): после
 * применения, сброса, смены выделения или правки матрицы поля заново
 * выводятся из сцены — у одиночной из `decomposeSceneMatrix` (масштаб Y
 * показывается по модулю, отражение сохраняет знак при применении), у
 * группы всегда нейтраль 0/100/100/0. Без эффекта: устаревший черновик
 * просто не показывается, поэтому нет кадра со старыми значениями.
 */

export type TransformField = 'angle' | 'scaleX' | 'scaleY' | 'skewX';

type TransformDraft = Record<TransformField, string>;

type TransformErrorKey =
  'scenes.transformInvalid' | 'scenes.transformOutOfBounds';

const NEUTRAL_DRAFT: TransformDraft = {
  angle: '0',
  scaleX: '100',
  scaleY: '100',
  skewX: '0',
};

function formatFieldNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** Черновик полей: у одиночной — из декомпозиции матрицы, у группы — нейтраль. */
function fieldsFromTarget(target: TransformTarget | null): TransformDraft {
  if (!target || target.kind === 'group') return NEUTRAL_DRAFT;
  const parts = decomposeSceneMatrix(target.matrix);
  return {
    angle: formatFieldNumber(parts.angle),
    scaleX: formatFieldNumber(parts.scaleX * 100),
    // UI не создаёт отражение: знак `scaleY` остаётся в матрице, а поле
    // показывает модуль; применение сохраняет старый знак.
    scaleY: formatFieldNumber(Math.abs(parts.scaleY) * 100),
    skewX: formatFieldNumber(parts.skewX),
  };
}

function parseFieldNumber(value: string): number {
  const normalized = value.trim().replace(',', '.');
  if (normalized === '') return Number.NaN;
  return Number(normalized);
}

function parseDraft(draft: TransformDraft): TransformFields | null {
  const fields: TransformFields = {
    angle: parseFieldNumber(draft.angle),
    scaleX: parseFieldNumber(draft.scaleX),
    scaleY: parseFieldNumber(draft.scaleY),
    skewX: parseFieldNumber(draft.skewX),
  };
  return [fields.angle, fields.scaleX, fields.scaleY, fields.skewX].every(
    Number.isFinite,
  )
    ? fields
    : null;
}

function targetKey(scene: SceneRecord, target: TransformTarget | null): string {
  if (!target) return 'none';
  if (target.kind === 'group') {
    const members = target.primitives
      .map(
        (primitive) =>
          `${primitive.id}=${primitive.matrix ? primitive.matrix.join(',') : '-'}`,
      )
      .join('|');
    return `group:${scene.id}:${members}`;
  }
  return `single:${scene.id}:${target.primitive.id}:${target.matrix.join(',')}:${target.primitive.kind}`;
}

export function useSceneTransform({
  scene,
  selection,
  readOnly,
  onSceneChange,
}: {
  scene: SceneRecord;
  selection: SceneSelection;
  readOnly: boolean;
  onSceneChange: (scene: SceneRecord) => void;
}) {
  const target = useMemo(
    () => transformTarget(scene, selection),
    [scene, selection],
  );
  const key = targetKey(scene, target);
  const [state, setState] = useState<{
    key: string;
    values: TransformDraft;
    error: TransformErrorKey | null;
  }>({ key: '', values: NEUTRAL_DRAFT, error: null });
  const synced = state.key === key;
  const fields = synced ? state.values : fieldsFromTarget(target);
  const error = synced ? state.error : null;

  const setField = useCallback(
    (field: TransformField, value: string) => {
      setState((current) => ({
        key,
        values: {
          ...(current.key === key ? current.values : fieldsFromTarget(target)),
          [field]: value,
        },
        error: null,
      }));
    },
    [key, target],
  );

  const apply = useCallback((): boolean => {
    if (readOnly || !target) return false;
    const parsed = parseDraft(fields);
    if (!parsed) {
      setState({ key, values: fields, error: 'scenes.transformInvalid' });
      return false;
    }
    const result = applyNumericTransform(scene, selection, parsed);
    if (!result.ok) {
      setState({
        key,
        values: fields,
        error:
          result.reason === 'bounds'
            ? 'scenes.transformOutOfBounds'
            : 'scenes.transformInvalid',
      });
      return false;
    }
    setState({ key, values: fields, error: null });
    if (result.scene !== scene) onSceneChange(result.scene);
    return true;
  }, [fields, key, onSceneChange, readOnly, scene, selection, target]);

  const reset = useCallback((): boolean => {
    if (readOnly || !target || target.kind !== 'single') return false;
    const next = resetPrimitiveTransform(scene, target.primitive.id);
    if (next === scene) return false;
    setState({ key, values: fields, error: null });
    onSceneChange(next);
    return true;
  }, [fields, key, onSceneChange, readOnly, scene, target]);

  const canReset =
    !readOnly &&
    target?.kind === 'single' &&
    hasTransformMatrix(target.primitive);

  return {
    target,
    fields,
    error,
    setField,
    apply,
    reset,
    canReset,
    readOnly,
  };
}
