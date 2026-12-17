'use client';

import { useEffect, useState } from 'react';

import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ChoiceTile } from '@/components/ui/choice-tile';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/context/language-context';
import {
  DEFAULT_LOCATION_CANVAS,
  LOCATION_CANVAS_PRESETS,
} from '@/lib/parties/shared';
import {
  DEFAULT_BACKGROUND,
  DEFAULT_GRID,
  SCENE_LIMITS,
  type SceneBackground,
  type SceneGridUnit,
} from '@/lib/scene';

import {
  layoutErrorNotice,
  LayoutRequestError,
  type LayoutNotice,
  type LocationCreateInput,
  type LocationUpdateInput,
} from './layout-client';
import { LayoutErrorAlert, LayoutWarning } from './layout-dialog-parts';

type LocationFormState = {
  name: string;
  unit: SceneGridUnit;
  size: number;
  background: SceneBackground;
  cols: number;
  rows: number;
};

function formFromLocation(location: {
  name: string;
  grid: { unit: SceneGridUnit; size: number };
  background: SceneBackground;
  cols: number;
  rows: number;
}): LocationFormState {
  return {
    name: location.name,
    unit: location.grid.unit,
    size: location.grid.size,
    background: location.background,
    cols: location.cols,
    rows: location.rows,
  };
}

const DEFAULT_FORM: LocationFormState = {
  name: '',
  unit: DEFAULT_GRID.unit,
  size: DEFAULT_GRID.size,
  background: DEFAULT_BACKGROUND,
  cols: DEFAULT_LOCATION_CANVAS.cols,
  rows: DEFAULT_LOCATION_CANVAS.rows,
};

function isPresetCanvas(cols: number, rows: number): boolean {
  return LOCATION_CANVAS_PRESETS.some(
    (preset) => preset.cols === cols && preset.rows === rows,
  );
}

/**
 * ─── LANDMARK: LOCATION DIALOG ────────────────────────────────────────────
 * Создание и настройка локации: имя, холст (48×32 / 72×48), общая сетка и
 * фон. Холст фиксированный: сцены обязаны в него влезать, поэтому уменьшение
 * холста под уже размещённые сцены блокируется с именами мешающих сцен (сервер
 * повторит проверку `scene_out_of_canvas`). Сетка и фон принадлежат локации и
 * обязаны совпадать со всеми её сценами, поэтому при их изменении у
 * размещённых сцен запрашивается явное подтверждение и `applyToScenes`.
 *
 * Нестандартный (не из пресетов) холст показывается как есть отдельной
 * плиткой «Custom»: открыть и переименовать такую локацию можно, не теряя
 * размеры; изменить его можно выбором пресета.
 */
export function LocationDialog({
  open,
  onOpenChange,
  mode,
  chapterId,
  chapterName,
  location,
  scenesCount,
  scenes,
  onCreate,
  onUpdate,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  /** Глава, в которой создаётся локация, или глава редактируемой. */
  chapterId: string;
  chapterName: string;
  /** Редактируемая локация; для `create` не передаётся. */
  location?: {
    id: string;
    name: string;
    grid: { unit: SceneGridUnit; size: number };
    background: SceneBackground;
    cols: number;
    rows: number;
    scenes: readonly { sceneId: string; x: number; y: number }[];
  };
  /** Сколько сцен размещено в локации: от этого зависит подтверждение. */
  scenesCount: number;
  /** Сцены стола: по ним проверяется, влезают ли размещённые сцены в холст. */
  scenes?: readonly {
    id: string;
    name: string;
    grid: { cols: number; rows: number };
  }[];
  onCreate: (input: LocationCreateInput) => Promise<void>;
  onUpdate: (id: string, input: LocationUpdateInput) => Promise<void>;
  /** Удаление локации: диалог подтверждения открывает родитель. */
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState<LocationFormState>(() =>
    location ? formFromLocation(location) : DEFAULT_FORM,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<LayoutNotice | null>(null);
  const [confirmApply, setConfirmApply] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(location ? formFromLocation(location) : DEFAULT_FORM);
    setSubmitting(false);
    setError(null);
    setConfirmApply(false);
  }, [location, mode, open]);

  const initial = location ? formFromLocation(location) : DEFAULT_FORM;
  const gridChanged = form.unit !== initial.unit || form.size !== initial.size;
  const backgroundChanged = form.background !== initial.background;
  const canvasChanged =
    form.cols !== initial.cols || form.rows !== initial.rows;
  const dirty =
    mode === 'create' ||
    form.name.trim() !== initial.name ||
    gridChanged ||
    backgroundChanged ||
    canvasChanged;
  const sceneNames = new Map(
    (scenes ?? []).map((scene) => [scene.id, scene.name]),
  );
  const sceneGridById = new Map(
    (scenes ?? []).map((scene) => [scene.id, scene.grid]),
  );
  // Уменьшение холста не должно молча отрезать размещённые сцены: показываем,
  // какие именно сцены не влезают, и не даём сохранить, пока их не подвинут.
  const overflowScenes =
    mode === 'edit' && canvasChanged && location
      ? location.scenes.flatMap((placement) => {
          const grid = sceneGridById.get(placement.sceneId);
          if (!grid) return [];
          if (
            placement.x + grid.cols <= form.cols &&
            placement.y + grid.rows <= form.rows
          ) {
            return [];
          }
          return [sceneNames.get(placement.sceneId) ?? placement.sceneId];
        })
      : [];
  const sizeValid =
    Number.isInteger(form.size) &&
    form.size >= SCENE_LIMITS.cellSizeMin &&
    form.size <= SCENE_LIMITS.cellSizeMax;

  const patch = (next: Partial<LocationFormState>) => {
    setForm((current) => ({ ...current, ...next }));
    setConfirmApply(false);
    setError(null);
  };

  const submit = async () => {
    const name = form.name.trim();
    if (!name || !sizeValid || submitting || overflowScenes.length > 0) return;
    if (mode === 'edit' && location && !dirty) {
      onOpenChange(false);
      return;
    }
    const needsApply =
      mode === 'edit' &&
      Boolean(location) &&
      scenesCount > 0 &&
      (gridChanged || backgroundChanged);
    if (needsApply && !confirmApply) {
      setConfirmApply(true);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (mode === 'create') {
        await onCreate({
          chapterId,
          name,
          grid: { unit: form.unit, size: form.size },
          background: form.background,
          cols: form.cols,
          rows: form.rows,
        });
      } else if (location) {
        await onUpdate(location.id, {
          name,
          grid: { unit: form.unit, size: form.size },
          background: form.background,
          cols: form.cols,
          rows: form.rows,
          ...(needsApply || confirmApply ? { applyToScenes: true } : {}),
        });
      }
      onOpenChange(false);
    } catch (caught) {
      // Сцена могла появиться в локации между открытием диалога и
      // сохранением: сервер отвечает конфликтом сетки/фона, и вместо
      // ошибки предлагаем то же явное подтверждение.
      if (
        !confirmApply &&
        caught instanceof LayoutRequestError &&
        caught.reason === 'layout_conflict' &&
        (caught.code === 'grid_mismatch' ||
          caught.code === 'background_mismatch')
      ) {
        setConfirmApply(true);
      } else {
        setError(
          layoutErrorNotice(caught, sceneNames, {
            canvas: { cols: form.cols, rows: form.rows },
            locationName: location?.name ?? form.name.trim(),
          }),
        );
      }
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setError(null);
          setConfirmApply(false);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent data-testid="location-dialog">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create'
              ? t('scenes.newLocationTitle')
              : t('scenes.locationDialogTitleEdit')}
          </DialogTitle>
          <DialogDescription>
            {mode === 'create'
              ? t('scenes.newLocationInChapter', { chapter: chapterName })
              : t('scenes.locationSettingsDesc')}
          </DialogDescription>
        </DialogHeader>

        {confirmApply ? (
          <div className="space-y-3">
            <LayoutWarning
              title={t('scenes.applyToScenesTitle', { count: scenesCount })}
              description={t('scenes.applyToScenesDesc', {
                location: location?.name ?? form.name.trim(),
              })}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmApply(false)}
              >
                {t('common.back')}
              </Button>
              <Button
                type="button"
                disabled={submitting}
                onClick={() => void submit()}
                data-testid="location-apply-to-scenes"
              >
                {t('scenes.applyToScenesConfirm')}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="location-name">
                  {t('scenes.locationName')}
                </Label>
                <Input
                  id="location-name"
                  value={form.name}
                  maxLength={SCENE_LIMITS.locationNameChars}
                  placeholder={t('scenes.locationNamePlaceholder')}
                  onChange={(event) => patch({ name: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void submit();
                  }}
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t('scenes.canvasLabel')}</Label>
                <div
                  className="grid grid-cols-2 gap-2"
                  data-testid="location-canvas-presets"
                >
                  {LOCATION_CANVAS_PRESETS.map((preset) => {
                    const selected =
                      form.cols === preset.cols && form.rows === preset.rows;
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
                          patch({ cols: preset.cols, rows: preset.rows })
                        }
                        testId={`location-canvas-${preset.cols}x${preset.rows}`}
                        className="p-2.5"
                      />
                    );
                  })}
                </div>
                {!isPresetCanvas(form.cols, form.rows) ? (
                  <div
                    data-testid="location-canvas-custom"
                    data-selected="true"
                    className="border-primary bg-accent/40 rounded-lg border p-2.5 text-sm"
                  >
                    <span className="block font-semibold">
                      {t('scenes.canvasPresetCustom', {
                        cols: form.cols,
                        rows: form.rows,
                      })}
                    </span>
                    <span className="text-muted-foreground mt-0.5 block text-xs">
                      {t('scenes.canvasPresetCustomHint')}
                    </span>
                  </div>
                ) : null}
                <p className="text-muted-foreground text-xs">
                  {t('scenes.locationCanvasHint')}
                </p>
                {overflowScenes.length > 0 ? (
                  <p
                    className="text-warning text-xs"
                    data-testid="location-canvas-overflow"
                  >
                    {t('scenes.canvasShrinkBlocked', {
                      cols: form.cols,
                      rows: form.rows,
                      names: overflowScenes.join(', '),
                    })}
                  </p>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label>{t('scenes.gridUnit')}</Label>
                  <Select
                    value={form.unit}
                    onValueChange={(value) =>
                      patch({ unit: value as SceneGridUnit })
                    }
                  >
                    <SelectTrigger aria-label={t('scenes.gridUnit')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ft">{t('scenes.unitFt')}</SelectItem>
                      <SelectItem value="m">{t('scenes.unitM')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="location-cell-size">
                    {t('scenes.gridSize')}
                  </Label>
                  <Input
                    id="location-cell-size"
                    type="number"
                    min={SCENE_LIMITS.cellSizeMin}
                    max={SCENE_LIMITS.cellSizeMax}
                    value={form.size}
                    onChange={(event) =>
                      patch({ size: Number(event.target.value) })
                    }
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>{t('scenes.background')}</Label>
                <Select
                  value={form.background}
                  onValueChange={(value) =>
                    patch({ background: value as SceneBackground })
                  }
                >
                  <SelectTrigger aria-label={t('scenes.background')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="stone-dark">
                      {t('scenes.backgroundStone')}
                    </SelectItem>
                    <SelectItem value="paper">
                      {t('scenes.backgroundPaper')}
                    </SelectItem>
                    <SelectItem value="none">
                      {t('scenes.backgroundNone')}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <p className="text-muted-foreground text-xs">
                {t('scenes.locationGridHint')}
              </p>
              {mode === 'edit' &&
              scenesCount > 0 &&
              (gridChanged || backgroundChanged) ? (
                <p
                  className="text-warning text-xs"
                  data-testid="location-apply-hint"
                >
                  {t('scenes.applyToScenesHint', { count: scenesCount })}
                </p>
              ) : null}
            </div>
            <LayoutErrorAlert notice={error} />
            <DialogFooter>
              {mode === 'edit' && onDelete ? (
                <Button
                  type="button"
                  variant="outline"
                  className="text-destructive-soft-foreground sm:mr-auto"
                  onClick={onDelete}
                  data-testid="location-delete"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                  {t('scenes.deleteLocation')}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="button"
                disabled={
                  !form.name.trim() ||
                  !sizeValid ||
                  submitting ||
                  !dirty ||
                  overflowScenes.length > 0
                }
                onClick={() => void submit()}
                data-testid="location-dialog-submit"
              >
                {mode === 'create'
                  ? t('scenes.locationCreate')
                  : t('scenes.locationSave')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
