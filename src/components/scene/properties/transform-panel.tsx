'use client';

import { RotateCcw } from 'lucide-react';

import type { SceneSelection } from '@/components/scene/scene-editor-types';
import {
  useSceneTransform,
  type TransformField,
} from '@/components/scene/use-scene-transform';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from '@/context/language-context';
import { SCENE_TRANSFORM_LIMITS, type SceneRecord } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TRANSFORM PANEL ─────────────────────────────────────
 * Секция «Трансформация» вкладки Properties: угол, масштаб X/Y и наклон X,
 * «Применить» и «Сбросить» (только одиночная фигура). Показывается лишь
 * тогда, когда `transformTarget` вернул цель: одиночная фигура без группы
 * или полная группа; у одиночного участника группы, множественного и
 * смешанного выделения секции нет (move для них остаётся).
 *
 * Поля — i18n, ошибки (`invalid`/`bounds`) — inline `role="alert"`;
 * read-only-режим оставляет поля видимыми, но выключенными, как остальные
 * свойства панели. Вся логика черновиков/применения — в `useSceneTransform`.
 */

const FIELD_DEFS: readonly {
  field: TransformField;
  testId: string;
  labelKey:
    'scenes.rotate' | 'scenes.scaleX' | 'scenes.scaleY' | 'scenes.skewX';
  min: number;
  max: number;
  step: number;
}[] = [
  {
    field: 'angle',
    testId: 'scene-transform-angle',
    labelKey: 'scenes.rotate',
    min: -SCENE_TRANSFORM_LIMITS.maxAngleDegrees,
    max: SCENE_TRANSFORM_LIMITS.maxAngleDegrees,
    step: 0.5,
  },
  {
    field: 'scaleX',
    testId: 'scene-transform-scale-x',
    labelKey: 'scenes.scaleX',
    min: SCENE_TRANSFORM_LIMITS.minScalePercent,
    max: SCENE_TRANSFORM_LIMITS.maxScalePercent,
    step: 1,
  },
  {
    field: 'scaleY',
    testId: 'scene-transform-scale-y',
    labelKey: 'scenes.scaleY',
    min: SCENE_TRANSFORM_LIMITS.minScalePercent,
    max: SCENE_TRANSFORM_LIMITS.maxScalePercent,
    step: 1,
  },
  {
    field: 'skewX',
    testId: 'scene-transform-skew-x',
    labelKey: 'scenes.skewX',
    // Предел поля строго меньше 90°: при 90° матрица наклона вырождена.
    min: -(SCENE_TRANSFORM_LIMITS.skewLimitDegrees - 0.01),
    max: SCENE_TRANSFORM_LIMITS.skewLimitDegrees - 0.01,
    step: 0.5,
  },
];

export function SceneTransformPanel({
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
  const { t } = useTranslation();
  const { target, fields, error, setField, apply, reset, canReset } =
    useSceneTransform({ scene, selection, readOnly, onSceneChange });
  if (!target) return null;
  return (
    <div
      data-testid="scene-transform-panel"
      className="border-border mt-2 space-y-2 border-t pt-2"
    >
      <h4 className="text-xs font-semibold">{t('scenes.transform')}</h4>
      <p className="text-muted-foreground text-xs">
        {t(
          target.kind === 'group'
            ? 'scenes.transformGroupHint'
            : 'scenes.transformHint',
        )}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {FIELD_DEFS.map((def) => (
          <div key={def.field} className="space-y-1">
            <Label htmlFor={def.testId}>{t(def.labelKey)}</Label>
            <Input
              id={def.testId}
              data-testid={def.testId}
              type="number"
              inputMode="decimal"
              min={def.min}
              max={def.max}
              step={def.step}
              value={fields[def.field]}
              disabled={readOnly}
              onChange={(event) => setField(def.field, event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  apply();
                }
              }}
            />
          </div>
        ))}
      </div>
      {error ? (
        <p
          role="alert"
          data-testid="scene-transform-error"
          className="text-destructive-soft-foreground text-xs"
        >
          {t(error)}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="sm"
          disabled={readOnly}
          data-testid="scene-transform-apply"
          onClick={apply}
        >
          {t('scenes.applyTransform')}
        </Button>
        {target.kind === 'single' ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canReset}
            data-testid="scene-transform-reset"
            onClick={reset}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            {t('scenes.resetTransform')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
