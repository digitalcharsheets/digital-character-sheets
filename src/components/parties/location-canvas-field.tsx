'use client';

import { useState } from 'react';

import { ChoiceTile } from '@/components/ui/choice-tile';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from '@/context/language-context';
import {
  canvasSideLimit,
  DEFAULT_LOCATION_CANVAS,
  isCustomCanvasSideValid,
  isPresetLocationCanvas,
  LOCATION_CANVAS_CUSTOM_MAX,
  LOCATION_CANVAS_MIN,
  LOCATION_CANVAS_PRESETS,
  parseCanvasSideText,
  parseLocationCanvasInput,
  validateLocationCanvasInput,
  type PartyLocationCanvas,
} from '@/lib/parties/shared';
import { cn } from '@/lib/utils';

/** Текст полей «Ширина»/«Высота»: пустое и нечисловое остаётся как введено. */
export interface LocationCanvasDraft {
  colsText: string;
  rowsText: string;
}

/**
 * ─── LANDMARK: LOCATION CANVAS FIELD ─────────────────────────────────────
 * Выбор холста локации: пресеты 48×32 / 72×48 и свой размер (8…150 клеток на
 * сторону). Поля видны и при пресете, чтобы размер можно было сразу поменять;
 * ввод в них переводит выбор в «свой размер». Легаси-сторона больше 150
 * сохраняется и может только уменьшаться: предел поля — `canvasSideLimit`,
 * он же ограничивает `max` и текст ошибки.
 *
 * Компонент управляемый: текст полей хранит форма, а не поле ввода, иначе
 * «1»/пустое превращались бы в 0/NaN и очистка поля ломалась.
 */
export function LocationCanvasField({
  draft,
  initial = null,
  onChange,
}: {
  draft: LocationCanvasDraft;
  /** Холст редактируемой локации; для создания не передаётся. */
  initial?: PartyLocationCanvas | null;
  onChange: (next: LocationCanvasDraft) => void;
}) {
  const { t } = useTranslation();
  // Фокус в поле — тоже переход к своему размеру: пресет при этом ещё может
  // подсвечиваться, пока значения совпадают, но ввод уже идёт в custom.
  const [focused, setFocused] = useState(false);

  const colsLimit = canvasSideLimit(initial?.cols);
  const rowsLimit = canvasSideLimit(initial?.rows);
  const parsedCols = parseCanvasSideText(draft.colsText);
  const parsedRows = parseCanvasSideText(draft.rowsText);
  const colsValid = isCustomCanvasSideValid(parsedCols, initial?.cols);
  const rowsValid = isCustomCanvasSideValid(parsedRows, initial?.rows);
  const parsedCanvas = parseLocationCanvasInput(draft.colsText, draft.rowsText);
  const validCanvas =
    parsedCanvas !== null &&
    validateLocationCanvasInput(
      parsedCanvas.cols,
      parsedCanvas.rows,
      initial,
    ) === 'ok'
      ? parsedCanvas
      : null;
  const isPreset =
    validCanvas !== null &&
    isPresetLocationCanvas(validCanvas.cols, validCanvas.rows);
  const customActive = !validCanvas || !isPreset || focused;
  const legacyHint =
    validCanvas !== null &&
    ((validCanvas.cols > LOCATION_CANVAS_CUSTOM_MAX &&
      (initial?.cols ?? 0) > LOCATION_CANVAS_CUSTOM_MAX) ||
      (validCanvas.rows > LOCATION_CANVAS_CUSTOM_MAX &&
        (initial?.rows ?? 0) > LOCATION_CANVAS_CUSTOM_MAX));

  const title =
    validCanvas !== null && !isPreset
      ? t('scenes.canvasPresetCustom', {
          cols: validCanvas.cols,
          rows: validCanvas.rows,
        })
      : t('scenes.canvasCustomTitle');
  const hint =
    validCanvas !== null && !isPreset
      ? t('scenes.canvasPresetCustomHint')
      : t('scenes.canvasCustomHint');

  const setCols = (value: string) =>
    onChange({ colsText: value, rowsText: draft.rowsText });
  const setRows = (value: string) =>
    onChange({ colsText: draft.colsText, rowsText: value });

  return (
    <div className="space-y-1.5">
      <Label>{t('scenes.canvasLabel')}</Label>
      <div
        className="grid grid-cols-2 gap-2"
        role="group"
        aria-label={t('scenes.canvasLabel')}
        data-testid="location-canvas-presets"
      >
        {LOCATION_CANVAS_PRESETS.map((preset) => {
          const selected =
            validCanvas !== null &&
            validCanvas.cols === preset.cols &&
            validCanvas.rows === preset.rows;
          const isDefault =
            preset.cols === DEFAULT_LOCATION_CANVAS.cols &&
            preset.rows === DEFAULT_LOCATION_CANVAS.rows;
          return (
            <ChoiceTile
              key={`${preset.cols}x${preset.rows}`}
              title={`${preset.cols}×${preset.rows}`}
              description={
                isDefault
                  ? t('scenes.canvasPresetDefault')
                  : t('scenes.canvasPresetLarge')
              }
              selected={selected}
              onClick={() =>
                onChange({
                  colsText: String(preset.cols),
                  rowsText: String(preset.rows),
                })
              }
              testId={`location-canvas-${preset.cols}x${preset.rows}`}
              className="p-2.5"
            />
          );
        })}
      </div>
      <div
        data-testid="location-canvas-custom"
        data-selected={customActive ? 'true' : 'false'}
        className={cn(
          'focus-within:border-primary rounded-lg border p-2.5 text-sm transition-colors',
          customActive ? 'border-primary bg-accent/40' : 'border-border',
        )}
      >
        <span className="block font-semibold">{title}</span>
        <span className="text-muted-foreground mt-0.5 block text-xs">
          {hint}
        </span>
        {legacyHint ? (
          <p
            className="text-warning mt-1.5 text-xs"
            data-testid="location-canvas-legacy-hint"
          >
            {t('scenes.canvasLegacyHint', {
              max: LOCATION_CANVAS_CUSTOM_MAX,
            })}
          </p>
        ) : null}
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor="location-canvas-width" className="text-xs">
              {t('scenes.canvasWidth')}
            </Label>
            <Input
              id="location-canvas-width"
              data-testid="location-canvas-width"
              type="number"
              inputMode="numeric"
              min={LOCATION_CANVAS_MIN}
              max={colsLimit}
              step={1}
              value={draft.colsText}
              aria-invalid={colsValid ? undefined : true}
              aria-describedby={
                colsValid ? undefined : 'location-canvas-width-error'
              }
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onChange={(event) => setCols(event.target.value)}
              className="h-9"
            />
            {!colsValid ? (
              <p
                id="location-canvas-width-error"
                data-testid="location-canvas-width-error"
                role="alert"
                className="text-destructive-soft-foreground text-xs"
              >
                {t('scenes.canvasRange', {
                  min: LOCATION_CANVAS_MIN,
                  max: colsLimit,
                })}
              </p>
            ) : null}
          </div>
          <div className="space-y-1">
            <Label htmlFor="location-canvas-height" className="text-xs">
              {t('scenes.canvasHeight')}
            </Label>
            <Input
              id="location-canvas-height"
              data-testid="location-canvas-height"
              type="number"
              inputMode="numeric"
              min={LOCATION_CANVAS_MIN}
              max={rowsLimit}
              step={1}
              value={draft.rowsText}
              aria-invalid={rowsValid ? undefined : true}
              aria-describedby={
                rowsValid ? undefined : 'location-canvas-height-error'
              }
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onChange={(event) => setRows(event.target.value)}
              className="h-9"
            />
            {!rowsValid ? (
              <p
                id="location-canvas-height-error"
                data-testid="location-canvas-height-error"
                role="alert"
                className="text-destructive-soft-foreground text-xs"
              >
                {t('scenes.canvasRange', {
                  min: LOCATION_CANVAS_MIN,
                  max: rowsLimit,
                })}
              </p>
            ) : null}
          </div>
        </div>
      </div>
      <p className="text-muted-foreground text-xs">
        {t('scenes.locationCanvasHint')}
      </p>
    </div>
  );
}
