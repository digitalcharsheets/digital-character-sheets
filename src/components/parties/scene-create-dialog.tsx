'use client';

import { useEffect, useState } from 'react';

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
import { useTranslation } from '@/context/language-context';
import {
  SCENE_GRID_PRESETS,
  SCENE_LIMITS,
  type SceneGridPreset,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE CREATE DIALOG ────────────────────────────────────────
 * Создание сцены: имя и пресет размера 24×16 (дефолт), 24×24 или 16×12.
 * Родитель выбирается не здесь, а там, откуда диалог открыт: в библиотеке
 * это выбранная глава, в обзоре локации — сама локация. В локации размер
 * клетки и фон наследуются от неё, у одиночной сцены — дефолт; пресет
 * задаёт только `cols`/`rows`. Пресеты, которые не влезают в холст локации,
 * заблокированы: сервер отклонил бы такую сцену при размещении.
 */
const PRESET_DESCRIPTION: Record<
  string,
  'scenes.gridPresetWide' | 'scenes.gridPresetSquare' | 'scenes.gridPresetSmall'
> = {
  '24x16': 'scenes.gridPresetWide',
  '24x24': 'scenes.gridPresetSquare',
  '16x12': 'scenes.gridPresetSmall',
};

function presetKey(preset: SceneGridPreset): string {
  return `${preset.cols}x${preset.rows}`;
}

export function SceneCreateDialog({
  open,
  onOpenChange,
  onCreate,
  chapterName,
  locationName,
  canvas,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `true` — сцена создана; диалог закрывается сам. */
  onCreate: (name: string, grid: SceneGridPreset) => Promise<boolean>;
  /** Глава, в которой появится одиночная сцена (если не в локации). */
  chapterName?: string;
  /** Локация, в которую войдёт новая сцена; сетка и фон наследуются. */
  locationName?: string;
  /** Холст локации: пресеты больше него недоступны. */
  canvas?: { cols: number; rows: number };
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [grid, setGrid] = useState<SceneGridPreset>(SCENE_GRID_PRESETS[0]);
  const [submitting, setSubmitting] = useState(false);

  const fits = (preset: SceneGridPreset): boolean =>
    !canvas || (preset.cols <= canvas.cols && preset.rows <= canvas.rows);
  const available = SCENE_GRID_PRESETS.filter(fits);

  useEffect(() => {
    if (!open) return;
    setName('');
    setGrid(SCENE_GRID_PRESETS.find(fits) ?? SCENE_GRID_PRESETS[0]);
    setSubmitting(false);
    // Пресеты и холст читаются при открытии: диалог не меняет локацию, пока
    // открыт, а смена холста не должна сбрасывать введённое имя.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const reset = () => {
    setName('');
    setGrid(SCENE_GRID_PRESETS[0]);
    setSubmitting(false);
  };

  const selectedAvailable = fits(grid);

  const submit = async () => {
    const trimmedName = name.trim();
    if (!trimmedName || submitting || !selectedAvailable) return;
    setSubmitting(true);
    const created = await onCreate(trimmedName, grid);
    if (created) {
      reset();
      onOpenChange(false);
    } else {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent data-testid="scene-create-dialog">
        <DialogHeader>
          <DialogTitle>{t('scenes.newTitle')}</DialogTitle>
          <DialogDescription>
            {locationName
              ? t('scenes.newInLocationDesc', { location: locationName })
              : chapterName
                ? t('scenes.newInChapterDesc', { chapter: chapterName })
                : t('scenes.newDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="new-scene-name">{t('scenes.sceneName')}</Label>
            <Input
              id="new-scene-name"
              value={name}
              maxLength={SCENE_LIMITS.nameChars}
              placeholder={t('scenes.namePlaceholder')}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submit();
              }}
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('scenes.gridPresetLabel')}</Label>
            <div
              className="grid grid-cols-3 gap-2"
              role="group"
              aria-label={t('scenes.gridPresetLabel')}
              data-testid="scene-grid-presets"
            >
              {SCENE_GRID_PRESETS.map((preset) => {
                const key = presetKey(preset);
                const allowed = fits(preset);
                const isSelected =
                  allowed &&
                  grid.cols === preset.cols &&
                  grid.rows === preset.rows;
                return (
                  <ChoiceTile
                    key={key}
                    title={`${preset.cols}×${preset.rows}`}
                    description={t(
                      PRESET_DESCRIPTION[key] ?? 'scenes.gridPresetWide',
                    )}
                    selected={isSelected}
                    disabled={!allowed}
                    onClick={() => setGrid(preset)}
                    testId={`scene-grid-preset-${key}`}
                    className="p-2.5"
                  />
                );
              })}
            </div>
            {canvas && available.length === 0 ? (
              <p
                className="text-warning text-xs"
                data-testid="scene-grid-no-fit"
              >
                {t('scenes.gridPresetNoFit', {
                  cols: canvas.cols,
                  rows: canvas.rows,
                })}
              </p>
            ) : null}
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!name.trim() || submitting || !selectedAvailable}
            onClick={() => void submit()}
            data-testid="scene-create-submit"
          >
            {submitting ? t('scenes.creating') : t('scenes.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
