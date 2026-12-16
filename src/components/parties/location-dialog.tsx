'use client';

import { useEffect, useState } from 'react';

import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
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
};

function formFromLocation(location: {
  name: string;
  grid: { unit: SceneGridUnit; size: number };
  background: SceneBackground;
}): LocationFormState {
  return {
    name: location.name,
    unit: location.grid.unit,
    size: location.grid.size,
    background: location.background,
  };
}

/**
 * ─── LANDMARK: LOCATION DIALOG ────────────────────────────────────────────
 * Создание и настройка локации: имя, общая сетка и фон. Сетка и фон
 * принадлежат локации и обязаны совпадать со всеми её сценами, поэтому при
 * изменении у размещённых сцен запрашивается явное подтверждение и
 * `applyToScenes`: молча переписать чужие карты нельзя, а оставить
 * рассогласованными — тем более.
 */
export function LocationDialog({
  open,
  onOpenChange,
  mode,
  chapterId,
  chapterName,
  location,
  scenesCount,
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
  };
  /** Сколько сцен размещено в локации: от этого зависит подтверждение. */
  scenesCount: number;
  onCreate: (input: LocationCreateInput) => Promise<void>;
  onUpdate: (id: string, input: LocationUpdateInput) => Promise<void>;
  /** Удаление локации: диалог подтверждения открывает родитель. */
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const [form, setForm] = useState<LocationFormState>(() =>
    location
      ? formFromLocation(location)
      : {
          name: '',
          unit: DEFAULT_GRID.unit,
          size: DEFAULT_GRID.size,
          background: DEFAULT_BACKGROUND,
        },
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<LayoutNotice | null>(null);
  const [confirmApply, setConfirmApply] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(
      location
        ? formFromLocation(location)
        : {
            name: '',
            unit: DEFAULT_GRID.unit,
            size: DEFAULT_GRID.size,
            background: DEFAULT_BACKGROUND,
          },
    );
    setSubmitting(false);
    setError(null);
    setConfirmApply(false);
  }, [location, mode, open]);

  const initial = location
    ? formFromLocation(location)
    : {
        name: '',
        unit: DEFAULT_GRID.unit,
        size: DEFAULT_GRID.size,
        background: DEFAULT_BACKGROUND,
      };
  const gridChanged = form.unit !== initial.unit || form.size !== initial.size;
  const backgroundChanged = form.background !== initial.background;
  const dirty =
    mode === 'create' ||
    form.name.trim() !== initial.name ||
    gridChanged ||
    backgroundChanged;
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
    if (!name || !sizeValid || submitting) return;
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
        });
      } else if (location) {
        await onUpdate(location.id, {
          name,
          grid: { unit: form.unit, size: form.size },
          background: form.background,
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
        setError(layoutErrorNotice(caught));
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
                  !form.name.trim() || !sizeValid || submitting || !dirty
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
