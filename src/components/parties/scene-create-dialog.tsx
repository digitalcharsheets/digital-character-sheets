'use client';

import { useEffect, useState } from 'react';

import {
  SceneTemplatePicker,
  templateChoiceGrid,
  templateFitsCanvas,
  type SceneCreateRequest,
  type SceneTemplateChoice,
} from '@/components/scene/scene-template-picker';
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
import { useToast } from '@/hooks/use-toast';
import {
  browserUserTemplateStorage,
  readUserTemplates,
  removeUserTemplate,
  SCENE_GRID_PRESETS,
  SCENE_LIMITS,
  type SceneGridPreset,
  type SceneUserTemplate,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SCENE CREATE DIALOG ────────────────────────────────────────
 * Создание сцены: имя, шаблон (встроенный пресет или пользовательский с
 * этого устройства) и пресет размера 24×16 (дефолт), 24×24 или 16×12.
 * Родитель выбирается не здесь, а там, откуда диалог открыт: в библиотеке
 * это выбранная глава, в обзоре локации — сама локация. В локации размер
 * клетки и фон наследуются от неё; пресет размера и шаблон задают `cols`/
 * `rows`, а шаблон ещё фон/фактуру и содержимое (у одиночной сцены). Пресеты
 * и шаблоны, которые не влезают в холст локации, заблокированы: сервер
 * отклонил бы такую сцену при размещении.
 *
 * «Пустая сцена» — это прежнее поведение (сетка из пресетов ниже, без
 * содержимого); выбор непустого шаблона блокирует пресеты размера и
 * показывает, откуда берутся сетка/фон/фактура.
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
  partyId,
  chapterName,
  locationName,
  canvas,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `true` — сцена создана; диалог закрывается сам. */
  onCreate: (request: SceneCreateRequest) => Promise<boolean>;
  /** Стол: по нему читаются пользовательские шаблоны устройства. */
  partyId: string;
  /** Глава, в которой появится одиночная сцена (если не в локации). */
  chapterName?: string;
  /** Локация, в которую войдёт новая сцена; сетка и фон наследуются. */
  locationName?: string;
  /** Холст локации: пресеты и шаблоны больше него недоступны. */
  canvas?: { cols: number; rows: number };
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [grid, setGrid] = useState<SceneGridPreset>(SCENE_GRID_PRESETS[0]);
  const [choice, setChoice] = useState<SceneTemplateChoice>({ kind: 'blank' });
  const [userTemplates, setUserTemplates] = useState<SceneUserTemplate[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const fits = (preset: SceneGridPreset): boolean =>
    templateFitsCanvas(preset, canvas);
  const available = SCENE_GRID_PRESETS.filter(fits);

  useEffect(() => {
    if (!open) return;
    setName('');
    setGrid(SCENE_GRID_PRESETS.find(fits) ?? SCENE_GRID_PRESETS[0]);
    setChoice({ kind: 'blank' });
    setUserTemplates(readUserTemplates(browserUserTemplateStorage(), partyId));
    setSubmitting(false);
    // Пресеты, холст и шаблоны читаются при открытии: диалог не меняет
    // локацию, пока открыт, а смена холста не должна сбрасывать имя.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const reset = () => {
    setName('');
    setGrid(SCENE_GRID_PRESETS[0]);
    setChoice({ kind: 'blank' });
    setSubmitting(false);
  };

  const templateSelected = choice.kind !== 'blank';
  const templateGrid = templateChoiceGrid(choice, userTemplates, grid);
  const selectedAvailable = templateSelected
    ? templateFitsCanvas(templateGrid, canvas)
    : fits(grid);

  const removeUser = (id: string) => {
    const result = removeUserTemplate(
      browserUserTemplateStorage(),
      partyId,
      id,
    );
    if (result.ok || result.reason === 'not-found') {
      setUserTemplates(result.templates);
      if (choice.kind === 'user' && choice.id === id) {
        setChoice({ kind: 'blank' });
      }
      return;
    }
    toast({
      variant: 'destructive',
      title: t(
        result.reason === 'storage'
          ? 'scenes.templateStorageError'
          : 'scenes.templateInvalid',
      ),
    });
  };

  const submit = async () => {
    const trimmedName = name.trim();
    if (!trimmedName || submitting || !selectedAvailable) return;
    setSubmitting(true);
    const created = await onCreate({
      name: trimmedName,
      preset: grid,
      template: choice,
    });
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
      <DialogContent data-testid="scene-create-dialog" className="sm:max-w-xl">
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
            <Label>{t('scenes.templateLabel')}</Label>
            <SceneTemplatePicker
              choice={choice}
              onChoiceChange={setChoice}
              userTemplates={userTemplates}
              onRemoveUserTemplate={removeUser}
              preset={grid}
              canvas={canvas}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('scenes.gridPresetLabel')}</Label>
            <div
              className={cn(
                'grid grid-cols-3 gap-2',
                templateSelected && 'opacity-60',
              )}
              role="group"
              aria-label={t('scenes.gridPresetLabel')}
              aria-disabled={templateSelected || undefined}
              data-testid="scene-grid-presets"
            >
              {SCENE_GRID_PRESETS.map((preset) => {
                const key = presetKey(preset);
                const allowed = fits(preset);
                const isSelected =
                  !templateSelected &&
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
                    disabled={templateSelected || !allowed}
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
            {templateSelected ? (
              <p
                className="text-muted-foreground text-xs"
                data-testid="scene-template-grid-note"
              >
                {t('scenes.templateGridNote')}
              </p>
            ) : null}
            {templateSelected && locationName ? (
              <p
                className="text-muted-foreground text-xs"
                data-testid="scene-template-location-note"
              >
                {t('scenes.templateLocationHint')}
              </p>
            ) : null}
            {templateSelected && canvas && !selectedAvailable ? (
              <p
                className="text-warning text-xs"
                data-testid="scene-template-no-fit"
              >
                {t('scenes.templateNoFit', {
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
