'use client';

import { Boxes, Eye, EyeOff, Layers, Map } from 'lucide-react';

import type { OcclusionMode } from '@/components/scene/use-occlusion-mode';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { cn } from '@/lib/utils';

import type { ScenePreviewViewMode } from './scene-preview-view';

/**
 * ─── LANDMARK: SCENE VIEW SWITCH ──────────────────────────────────────────
 * Переключатель вида карты для мастера: плоская карта / скос / диорама и
 * рентген (X-ray = тактический срез перекрытий). Живёт в `components/scene`,
 * а не в `display`: `display` зависит от `scene`, обратное запрещено, а
 * предпросмотр сценария должен уметь те же виды, что и ТВ.
 *
 * Разметка — группа кнопок с `aria-pressed` (как на ТВ): вид и рентген —
 * взаимоисключающие наборы, а не вкладки; выбранный вид виден и по иконке,
 * и по `aria-pressed`. Кнопки рассчитаны на тёмный шелл просмотра.
 */
const VIEW_OPTIONS: readonly {
  id: ScenePreviewViewMode;
  icon: typeof Map;
  label: 'display.viewFlat' | 'display.viewSkew' | 'display.viewDiorama';
  testId: string;
}[] = [
  {
    id: 'flat',
    icon: Map,
    label: 'display.viewFlat',
    testId: 'scene-view-flat',
  },
  {
    id: 'skew',
    icon: Layers,
    label: 'display.viewSkew',
    testId: 'scene-view-skew',
  },
  {
    id: 'diorama',
    icon: Boxes,
    label: 'display.viewDiorama',
    testId: 'scene-view-diorama',
  },
];

export function SceneViewSwitch({
  view,
  onSelectView,
  occlusionMode,
  onToggleOcclusion,
}: {
  view: ScenePreviewViewMode;
  onSelectView: (view: ScenePreviewViewMode) => void;
  /** Рентген доступен только мастеру; без обработчика кнопки нет. */
  occlusionMode?: OcclusionMode;
  onToggleOcclusion?: () => void;
}) {
  const { t } = useTranslation();
  const xray = occlusionMode === 'tactical';
  return (
    <div
      data-testid="scene-view-switch"
      className="flex shrink-0 items-center gap-1"
    >
      <div
        role="group"
        aria-label={t('scenes.previewView')}
        title={t('scenes.previewView')}
        className="flex h-8 shrink-0 items-center gap-0.5 rounded-lg border border-white/15 bg-white/5 p-0.5"
      >
        {VIEW_OPTIONS.map(({ id, icon: Icon, label, testId }) => (
          <Button
            key={id}
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-pressed={view === id}
            aria-label={t(label)}
            title={t(label)}
            onClick={() => onSelectView(id)}
            data-testid={testId}
            className={cn(
              'text-white hover:bg-white/15 hover:text-white',
              view === id && 'bg-white/20 text-white hover:bg-white/25',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden />
          </Button>
        ))}
      </div>
      {onToggleOcclusion ? (
        <div
          role="group"
          aria-label={t('display.occlusionToggle')}
          className="flex h-8 shrink-0 items-center gap-0.5 rounded-lg border border-white/15 bg-white/5 p-0.5"
        >
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-pressed={xray}
            aria-label={t('display.occlusionToggle')}
            title={
              xray
                ? t('display.occlusionTacticalHint')
                : t('display.occlusionCinematicHint')
            }
            onClick={onToggleOcclusion}
            data-testid="scene-view-xray"
            className={cn(
              'text-white hover:bg-white/15 hover:text-white',
              xray && 'bg-white/20 text-white hover:bg-white/25',
            )}
          >
            {xray ? (
              <Eye className="h-4 w-4" aria-hidden />
            ) : (
              <EyeOff className="h-4 w-4" aria-hidden />
            )}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
