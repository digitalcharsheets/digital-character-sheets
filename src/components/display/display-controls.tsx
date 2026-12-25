'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  Boxes,
  Coffee,
  Eye,
  EyeOff,
  Layers,
  Map,
  Maximize,
  Minimize,
  Moon,
  Sun,
} from 'lucide-react';
import { useTheme } from 'next-themes';

import type { OcclusionMode } from '@/components/scene/use-occlusion-mode';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { surfaceSwatch } from '@/lib/scene';
import { cn } from '@/lib/utils';

import type { DisplayViewMode } from './display-view';

const THEMES = [
  { id: 'dark', icon: Moon, label: 'common.themeDark' },
  { id: 'light', icon: Sun, label: 'common.themeLight' },
  { id: 'warm', icon: Coffee, label: 'common.themeLightWarm' },
] as const;

/**
 * Переключатели экрана: язык, три глобальные темы и полный экран.
 *
 * Тема не «своя ТВ-тема», а та же light/dark/warm, что в приложении: экран
 * пишет выбор в тот же `next-themes` ключ, поэтому устройство запоминает его
 * для всех страниц. Если общая настройка системная, активной показывается
 * тема, в которую она разрешилась: отдельной кнопки «Системная» в этой
 * компактной группе нет. Язык меняет только это устройство (`setLanguage`
 * пишет cookie), в стол ничего не сохраняется. `mounted` гасит расхождение
 * гидратации: сервер не знает выбранную тему. Переключатели вида карты и
 * рентген-режима показываются только на ТВ-ширине и тоже живут в localStorage
 * устройства.
 */
interface DisplayControlsProps {
  viewMode?: DisplayViewMode;
  canChooseView?: boolean;
  overridden?: boolean;
  onSelectView?: (mode: DisplayViewMode) => void;
  occlusionMode?: OcclusionMode;
  onToggleOcclusion?: () => void;
}

const VIEW_OPTIONS: readonly {
  id: DisplayViewMode;
  icon: typeof Map;
  label: 'display.viewFlat' | 'display.viewSkew' | 'display.viewDiorama';
}[] = [
  { id: 'flat', icon: Map, label: 'display.viewFlat' },
  { id: 'skew', icon: Layers, label: 'display.viewSkew' },
  { id: 'diorama', icon: Boxes, label: 'display.viewDiorama' },
];

export function DisplayControls({
  viewMode = 'flat',
  canChooseView = false,
  overridden = false,
  onSelectView,
  occlusionMode = 'tactical',
  onToggleOcclusion,
}: DisplayControlsProps = {}) {
  const { language, setLanguage, t } = useTranslation();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    setMounted(true);
    const sync = () => setFullscreen(Boolean(document.fullscreenElement));
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // Браузер может запретить fullscreen без жеста — экран остаётся как был.
    }
  }, []);

  return (
    <div className="flex items-center gap-1.5">
      {/* Все органы управления — один стандарт: одиночные кнопки outline
          icon-md 32×32 в общей рамке border-border, группы тем и видов —
          внешняя рамка h-8 с внутренними icon-sm 28×28; иконки 16 px. */}
      <Button
        type="button"
        variant="outline"
        size="icon-md"
        className="border-border shrink-0 rounded-md text-xs font-bold"
        onClick={() => setLanguage(language === 'en' ? 'ru' : 'en')}
        aria-label={t('display.language')}
      >
        {language === 'en' ? 'EN' : 'RU'}
      </Button>
      <div
        role="group"
        aria-label={t('display.theme')}
        className="border-border flex h-8 shrink-0 items-center gap-0.5 rounded-md border p-0.5"
      >
        {THEMES.map(({ id, icon: Icon, label }) => (
          <Button
            key={id}
            type="button"
            variant={mounted && resolvedTheme === id ? 'secondary' : 'ghost'}
            size="icon-sm"
            aria-pressed={mounted && resolvedTheme === id}
            aria-label={t(label)}
            onClick={() => setTheme(id)}
          >
            <Icon className="h-4 w-4" aria-hidden />
          </Button>
        ))}
      </div>
      {canChooseView && onSelectView ? (
        // Пояснение о блокировке живёт в title/aria, а не видимым текстом:
        // бейдж «Выбрано мастером» дублировал бы и без того очевидное
        // состояние disabled-кнопок.
        <div
          className="flex shrink-0 items-center gap-1"
          data-testid={overridden ? 'display-view-by-gm' : undefined}
          data-overridden={overridden ? 'true' : undefined}
          title={overridden ? t('display.viewByGmHint') : undefined}
        >
          <div
            role="group"
            aria-label={t('display.view')}
            title={overridden ? t('display.viewByGmHint') : undefined}
            className="border-border flex h-8 shrink-0 items-center gap-0.5 rounded-md border p-0.5"
            data-testid="display-view-group"
          >
            {VIEW_OPTIONS.map(({ id, icon: Icon, label }) => (
              <Button
                key={id}
                type="button"
                variant={viewMode === id ? 'secondary' : 'ghost'}
                size="icon-sm"
                aria-pressed={viewMode === id}
                aria-label={
                  overridden
                    ? `${t(label)} — ${t('display.viewByGmHint')}`
                    : t(label)
                }
                title={overridden ? t('display.viewByGm') : t(label)}
                disabled={overridden}
                onClick={() => onSelectView(id)}
                data-testid={`display-view-${id}`}
              >
                <Icon className="h-4 w-4" aria-hidden />
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {canChooseView && onToggleOcclusion ? (
        // Рентген-режим — настройка ТВ, как и группа видов: на планшете и
        // телефоне диорамы нет, поэтому кнопка там не нужна. Иконка и
        // aria-pressed показывают, включён ли тактический срез (Eye) или
        // кинематографичный режим без срезов (EyeOff). Рамка остаётся
        // одинаковой в обоих режимах, активный лишь заливается фоном.
        <Button
          type="button"
          variant="outline"
          size="icon-md"
          className={cn(
            'border-border shrink-0 rounded-md',
            occlusionMode === 'cinematic' &&
              'bg-secondary text-secondary-foreground hover:bg-secondary/80',
          )}
          aria-pressed={occlusionMode === 'cinematic'}
          aria-label={t('display.occlusionToggle')}
          title={t(
            occlusionMode === 'cinematic'
              ? 'display.occlusionCinematicHint'
              : 'display.occlusionTacticalHint',
          )}
          onClick={onToggleOcclusion}
          data-testid="display-occlusion-toggle"
        >
          {occlusionMode === 'cinematic' ? (
            <EyeOff className="h-4 w-4" aria-hidden />
          ) : (
            <Eye className="h-4 w-4" aria-hidden />
          )}
        </Button>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="icon-md"
        className="border-border shrink-0 rounded-md"
        onClick={() => void toggleFullscreen()}
        aria-label={
          fullscreen ? t('display.exitFullscreen') : t('display.fullscreen')
        }
      >
        {fullscreen ? (
          <Minimize className="h-4 w-4" aria-hidden />
        ) : (
          <Maximize className="h-4 w-4" aria-hidden />
        )}
      </Button>
    </div>
  );
}

/** Легенда карты: цвета контента, поэтому подписи короткие и без статусов. */
export function SceneLegend({ className }: { className?: string }) {
  const { t } = useTranslation();
  // Образцы цветов — из общего style-модуля ролей (`surfaceSwatch`), чтобы
  // легенда не расходилась с тем, как роль реально нарисована на карте.
  // `wall` в легенде по-прежнему «камень»: роль контурная, поэтому цвет —
  // обводка стены; `door`/`decor` добавлены, чтобы ТВ объяснял все шесть ролей.
  const items: Array<{ label: string; color: string }> = [
    { label: t('display.legendFloor'), color: surfaceSwatch('floor') },
    { label: t('display.legendWall'), color: surfaceSwatch('wall') },
    { label: t('display.legendWater'), color: surfaceSwatch('water') },
    { label: t('display.legendHazard'), color: surfaceSwatch('hazard') },
    { label: t('display.legendDoor'), color: surfaceSwatch('door') },
    { label: t('display.legendDecor'), color: surfaceSwatch('decor') },
  ];
  return (
    <ul
      className={cn(
        // flex-wrap: на телефоне шесть ролей не должны вылезать за экран.
        'border-border bg-card/90 text-muted-foreground text-11px flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-2.5 py-1 backdrop-blur',
        className,
      )}
    >
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-2.5 w-2.5 rounded-sm"
            style={{ backgroundColor: item.color }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
