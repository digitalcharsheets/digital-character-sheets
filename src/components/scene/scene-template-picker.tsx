'use client';

import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { ChoiceTile } from '@/components/ui/choice-tile';
import { useTranslation } from '@/context/language-context';
import type { TranslationKey } from '@/lib/i18n';
import {
  getSceneTemplate,
  SCENE_GRID_PRESETS,
  SCENE_TEMPLATES,
  type SceneGridPreset,
  type SceneTemplateId,
  type SceneUserTemplate,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE TEMPLATE PICKER ──────────────────────────────────────
 * Выбор шаблона в диалоге создания сцены (G5.3): встроенные пресеты
 * (`SCENE_TEMPLATES`; «Пустая сцена» — это обычный выбор размера ниже) и
 * пользовательские шаблоны с этого устройства с удалением и пометкой
 * «На этом устройстве». Пресет, чья сетка не влезает в холст локации,
 * недоступен: сервер отклонил бы такую сцену при размещении. Заголовки и
 * описания встроенных пресетов локализуются по стабильному id, а не берутся
 * из русского контента ядра.
 */
export type SceneTemplateChoice =
  | { kind: 'blank' }
  | { kind: 'builtin'; id: SceneTemplateId }
  | { kind: 'user'; id: string };

export interface SceneCreateRequest {
  name: string;
  /** Размер для «Пустой сцены»; у шаблона размер берётся из его сетки. */
  preset: SceneGridPreset;
  template: SceneTemplateChoice;
}

const TEMPLATE_LABELS: Record<
  SceneTemplateId,
  { title: TranslationKey; description: TranslationKey }
> = {
  empty: {
    title: 'scenes.templateBlankTitle',
    description: 'scenes.templateBlankDesc',
  },
  room: {
    title: 'scenes.templateRoomTitle',
    description: 'scenes.templateRoomDesc',
  },
  corridor: {
    title: 'scenes.templateCorridorTitle',
    description: 'scenes.templateCorridorDesc',
  },
  arena: {
    title: 'scenes.templateArenaTitle',
    description: 'scenes.templateArenaDesc',
  },
  camp: {
    title: 'scenes.templateCampTitle',
    description: 'scenes.templateCampDesc',
  },
};

/** Выбор по id встроенного пресета: «empty» — это «Пустая сцена», не пресет. */
export function templateChoiceForId(id: SceneTemplateId): SceneTemplateChoice {
  return id === 'empty' ? { kind: 'blank' } : { kind: 'builtin', id };
}

/** Стабильный ключ выбора для React и сравнения выбранной плитки. */
export function templateChoiceKey(choice: SceneTemplateChoice): string {
  if (choice.kind === 'blank') return 'blank';
  return `${choice.kind}:${choice.id}`;
}

/**
 * Сетка (cols×rows), которую даст выбор: у «Пустой сцены» — выбранный пресет
 * размера, у встроенного/пользовательского шаблона — его собственная.
 */
export function templateChoiceGrid(
  choice: SceneTemplateChoice,
  userTemplates: readonly SceneUserTemplate[],
  preset: SceneGridPreset,
): SceneGridPreset {
  if (choice.kind === 'blank') return { cols: preset.cols, rows: preset.rows };
  if (choice.kind === 'builtin') {
    const template = getSceneTemplate(choice.id);
    return template
      ? { cols: template.grid.cols, rows: template.grid.rows }
      : { cols: preset.cols, rows: preset.rows };
  }
  const user = userTemplates.find((item) => item.id === choice.id);
  return user
    ? { cols: user.content.grid.cols, rows: user.content.grid.rows }
    : { cols: preset.cols, rows: preset.rows };
}

export function templateFitsCanvas(
  grid: SceneGridPreset,
  canvas?: { cols: number; rows: number },
): boolean {
  return !canvas || (grid.cols <= canvas.cols && grid.rows <= canvas.rows);
}

/** Есть ли хоть один пресет размера, влезающий в холст локации. */
export function anyGridPresetFits(canvas?: {
  cols: number;
  rows: number;
}): boolean {
  return SCENE_GRID_PRESETS.some((preset) =>
    templateFitsCanvas(preset, canvas),
  );
}

export interface SceneTemplatePickerProps {
  choice: SceneTemplateChoice;
  onChoiceChange: (choice: SceneTemplateChoice) => void;
  userTemplates: readonly SceneUserTemplate[];
  onRemoveUserTemplate: (id: string) => void;
  /** Текущий выбранный пресет размера — для «Пустой сцены». */
  preset: SceneGridPreset;
  canvas?: { cols: number; rows: number };
  readOnly?: boolean;
}

export function SceneTemplatePicker({
  choice,
  onChoiceChange,
  userTemplates,
  onRemoveUserTemplate,
  preset,
  canvas,
  readOnly = false,
}: SceneTemplatePickerProps) {
  const { t } = useTranslation();
  const selectedKey = templateChoiceKey(choice);
  const blankAvailable = anyGridPresetFits(canvas);
  return (
    <div className="space-y-2">
      <div
        className="grid grid-cols-2 gap-2 sm:grid-cols-3"
        role="group"
        aria-label={t('scenes.templateLabel')}
        data-testid="scene-template-picker"
      >
        {SCENE_TEMPLATES.map((template) => {
          const option = templateChoiceForId(template.id);
          const grid = templateChoiceGrid(option, userTemplates, preset);
          const fits =
            option.kind === 'blank'
              ? blankAvailable
              : templateFitsCanvas(grid, canvas);
          const selected = selectedKey === templateChoiceKey(option);
          const meta =
            option.kind === 'blank'
              ? t('scenes.templateSizeFromPreset')
              : fits
                ? `${grid.cols}×${grid.rows}`
                : `${grid.cols}×${grid.rows} · ${t('scenes.templateNoFit', {
                    cols: canvas?.cols ?? 0,
                    rows: canvas?.rows ?? 0,
                  })}`;
          const labels = TEMPLATE_LABELS[template.id];
          return (
            <ChoiceTile
              key={template.id}
              title={t(labels.title)}
              description={t(labels.description)}
              meta={meta}
              selected={selected}
              disabled={readOnly || !fits}
              onClick={() => onChoiceChange(option)}
              testId={
                template.id === 'empty'
                  ? 'scene-template-empty'
                  : `scene-template-${template.id}`
              }
              className="h-full p-2.5"
            />
          );
        })}
        {userTemplates.map((template) => {
          const grid = template.content.grid;
          const fits = templateFitsCanvas(grid, canvas);
          const selected = selectedKey === `user:${template.id}`;
          const meta = fits
            ? `${grid.cols}×${grid.rows} · ${t('scenes.templateLocal')}`
            : `${grid.cols}×${grid.rows} · ${t('scenes.templateNoFit', {
                cols: canvas?.cols ?? 0,
                rows: canvas?.rows ?? 0,
              })}`;
          return (
            <div
              key={template.id}
              className="relative"
              data-testid="scene-template-user"
              data-template-id={template.id}
            >
              <ChoiceTile
                title={template.name}
                description={template.description}
                meta={meta}
                selected={selected}
                disabled={readOnly || !fits}
                onClick={() =>
                  onChoiceChange({ kind: 'user', id: template.id })
                }
                testId={`scene-template-user-${template.id}`}
                className="h-full w-full p-2.5 pr-9"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-destructive-soft-foreground absolute top-1 right-1 h-6 w-6"
                aria-label={t('scenes.templateDeleteNamed', {
                  name: template.name,
                })}
                title={t('scenes.templateDelete')}
                disabled={readOnly}
                onClick={() => onRemoveUserTemplate(template.id)}
                data-testid="scene-template-delete"
                data-template-id={template.id}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
              </Button>
            </div>
          );
        })}
      </div>
      {userTemplates.length > 0 ? (
        <p
          className="text-muted-foreground text-[11px]"
          data-testid="scene-template-local-hint"
        >
          {t('scenes.templateLocalHint')}
        </p>
      ) : null}
    </div>
  );
}
