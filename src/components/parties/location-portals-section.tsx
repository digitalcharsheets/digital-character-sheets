'use client';

import { Pencil, Plus, RotateCw, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { cn } from '@/lib/utils';

import type { PortalListEntry } from './location-map-geometry';

/**
 * ─── LANDMARK: LOCATION PORTALS SECTION ───────────────────────────────────
 * Вкладка «Переходы» в боковой панели обзора локации: список «откуда → куда»
 * с подписью или точкой, добавление/правка/удаление и состояния загрузки.
 * Заголовок вкладки живёт в `TabsList` обзора (D95), поэтому секция несёт
 * только подсказку, кнопку добавления и список.
 *
 * Пока GM-записи сцен не загружены или загрузка сорвалась, редактирование
 * заблокировано: собирать новый массив `portals` из неполной карты значило бы
 * молча стереть уже существующие переходы. Клик по строке выбирает исходную
 * сцену — она же подсвечивается на карте.
 */
export function LocationPortalsSection({
  entries,
  loading,
  failed,
  noTargets,
  canEdit,
  selectedSceneId,
  onSelectSource,
  onAdd,
  onEdit,
  onDelete,
  onRetry,
}: {
  entries: readonly PortalListEntry[];
  loading: boolean;
  failed: boolean;
  /** В локации меньше двух сцен: связывать нечего. */
  noTargets: boolean;
  /** GM на десктопе/планшете: кнопки добавления, правки и удаления. */
  canEdit: boolean;
  selectedSceneId: string | null;
  onSelectSource: (sceneId: string) => void;
  onAdd: () => void;
  onEdit: (entry: PortalListEntry) => void;
  onDelete: (sourceSceneId: string, portalId: string) => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const busy = loading || failed;

  return (
    <section
      data-testid="location-portals"
      aria-label={t('scenes.portalsTitle')}
      className="border-border bg-card rounded-lg border p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-muted-foreground min-w-0 text-xs">
          {t('scenes.locationPortalsHint')}
        </p>
        {canEdit ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="shrink-0"
            disabled={busy || noTargets}
            title={
              noTargets
                ? t('scenes.portalNoTargets')
                : busy
                  ? failed
                    ? t('scenes.portalsLoadError')
                    : t('scenes.portalsLoading')
                  : undefined
            }
            onClick={onAdd}
            data-testid="location-portal-add"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            {t('scenes.portalAdd')}
          </Button>
        ) : null}
      </div>
      {noTargets ? (
        <p
          className="text-muted-foreground mt-2 text-xs"
          data-testid="location-portals-empty"
        >
          {t('scenes.portalNoTargets')}
        </p>
      ) : failed ? (
        <div
          className="mt-2 flex flex-wrap items-center gap-2"
          data-testid="location-portals-error"
        >
          <p className="text-warning text-xs">{t('scenes.portalsLoadError')}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onRetry}
            data-testid="location-portals-retry"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden />
            {t('scenes.retry')}
          </Button>
        </div>
      ) : loading && entries.length === 0 ? (
        <p
          className="text-muted-foreground mt-2 text-xs"
          data-testid="location-portals-loading"
        >
          {t('scenes.portalsLoading')}
        </p>
      ) : entries.length === 0 ? (
        <p
          className="text-muted-foreground mt-2 text-xs"
          data-testid="location-portals-empty"
        >
          {t('scenes.portalListEmpty')}
        </p>
      ) : (
        <ul className="mt-2 space-y-1.5" data-testid="location-portal-list">
          {entries.map((entry) => {
            const label =
              entry.portal.label?.trim() ||
              entry.targetName ||
              t('scenes.portalUnnamed');
            const route = t('scenes.portalRoute', {
              from: entry.sourceName,
              to: entry.targetName ?? t('scenes.portalTargetMissing'),
            });
            const highlighted = entry.sourceSceneId === selectedSceneId;
            return (
              <li
                key={entry.portal.id}
                data-testid="location-portal-row"
                data-portal-id={entry.portal.id}
                data-source-scene-id={entry.sourceSceneId}
                data-target-scene-id={entry.targetSceneId}
                data-selected={highlighted ? 'true' : undefined}
                className={cn(
                  'border-border flex items-center gap-1.5 rounded-md border px-2 py-1.5',
                  highlighted && 'border-primary bg-primary-soft/40',
                )}
              >
                <button
                  type="button"
                  className="focus-visible:ring-ring min-w-0 flex-1 rounded text-left focus-visible:ring-2 focus-visible:outline-none"
                  onClick={() => onSelectSource(entry.sourceSceneId)}
                  data-testid="location-portal-select"
                >
                  {/* Маршрут переносится по словам: в узкой панели обрезка
                      скрывала цель перехода («… → Collapsed…»). */}
                  <span
                    className="block text-xs leading-snug font-medium break-words whitespace-normal"
                    data-testid="location-portal-route"
                    title={route}
                  >
                    {route}
                  </span>
                  <span
                    className="text-muted-foreground text-11px block leading-snug break-words"
                    data-testid="location-portal-caption"
                  >
                    {entry.portal.label?.trim() ||
                      t('scenes.scenePosition', {
                        x: entry.x,
                        y: entry.y,
                      })}
                  </span>
                </button>
                {canEdit ? (
                  <>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={t('scenes.portalEditNamed', { name: label })}
                      title={t('scenes.portalEdit')}
                      onClick={() => onEdit(entry)}
                      data-testid="location-portal-edit"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={t('scenes.portalDeleteNamed', {
                        name: label,
                      })}
                      title={t('scenes.portalDelete')}
                      onClick={() =>
                        onDelete(entry.sourceSceneId, entry.portal.id)
                      }
                      data-testid="location-portal-delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
