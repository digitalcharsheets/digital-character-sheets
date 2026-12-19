import { Plus, Spline, Trash2 } from 'lucide-react';

import type { MenuEntry } from '@/components/scene/scene-context-menu-model';
import type { VertexMenuState } from '@/components/scene/scene-vertex-edit';
import type { TranslationKey, TranslationVars } from '@/lib/i18n';
import type { ScenePoint, VertexPathArcFlags } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE VERTEX MENU ──────────────────────────────────────────
 * Пункты контекстного меню для правки вершин: «Добавить вершину»,
 * «Удалить вершину» и подменю флагов `A`-сегментов `path`. Вынесены из
 * `scene-context-menu-model`, чтобы модель меню оставалась в бюджете строк, а
 * доступность пунктов считалась в одном месте — `vertexMenuState` (пробы
 * ops: `addVertexAt`/`deleteVertexHandle`/`setPathArcFlags`).
 */

type Translate = (key: TranslationKey, vars?: TranslationVars) => string;

export interface VertexMenuHandlers {
  onAddVertex?: (primitiveId: string, point: ScenePoint) => void;
  onDeleteVertex?: (primitiveId: string, handleId: string) => void;
  onSetArcFlags?: (
    primitiveId: string,
    contour: number,
    segment: number,
    flags: VertexPathArcFlags,
  ) => void;
}

/** Верхний уровень меню: добавить/удалить вершину и вход в «Флаги дуги». */
export function buildVertexMenuEntries({
  vertex,
  t,
  handlers,
}: {
  vertex: VertexMenuState;
  t: Translate;
  handlers: VertexMenuHandlers;
}): MenuEntry[] {
  const items: MenuEntry[] = [
    {
      kind: 'action',
      id: 'add-vertex',
      label: t('scenes.addVertex'),
      icon: Plus,
      // Гаснет там, где ops вернул бы исходную сцену: лимит точек, конец
      // ребра/сегмента, невалидный результат.
      disabled: !vertex.canAdd,
      onSelect: () => {
        if (vertex.addPoint) {
          handlers.onAddVertex?.(vertex.primitiveId, vertex.addPoint);
        }
      },
    },
    {
      kind: 'action',
      id: 'delete-vertex',
      label: t('scenes.deleteVertex'),
      icon: Trash2,
      // Без выбранной ручки или ниже минимума вершин (полигон/линия/path).
      disabled: !vertex.canDelete,
      onSelect: () => {
        if (vertex.deleteHandleId) {
          handlers.onDeleteVertex?.(vertex.primitiveId, vertex.deleteHandleId);
        }
      },
    },
  ];
  if (vertex.pathArcs.length > 0) {
    items.push({
      kind: 'action',
      id: 'arc-flags',
      label: t('scenes.arcFlags'),
      icon: Spline,
      submenu: 'arc',
      onSelect: () => undefined,
    });
  }
  return items;
}

/**
 * Подменю «Флаги дуги»: по паре чекбоксов на каждый `A`-сегмент `path`
 * (`largeArc`/`sweep`). Пункт остаётся открытым, чтобы можно было переключить
 * оба флага; недоступный переключатель гаснет (полный эллипс вышел бы из
 * сетки — `setPathArcFlags` вернул бы исходную сцену).
 */
export function buildVertexArcEntries({
  vertex,
  t,
  handlers,
}: {
  vertex: VertexMenuState;
  t: Translate;
  handlers: VertexMenuHandlers;
}): MenuEntry[] {
  const items: MenuEntry[] = [];
  for (const arc of vertex.pathArcs) {
    // Нумерация сегментов — с единицы, как в подписях ручек.
    const index = arc.segment + 1;
    items.push({
      kind: 'action',
      id: `arc-large-${arc.contour}-${arc.segment}`,
      label: t('scenes.arcLargeArcSegment', { index }),
      role: 'menuitemcheckbox',
      checked: arc.largeArc,
      disabled: !arc.canToggleLargeArc,
      keepOpen: true,
      onSelect: () =>
        handlers.onSetArcFlags?.(vertex.primitiveId, arc.contour, arc.segment, {
          largeArc: !arc.largeArc,
        }),
    });
    items.push({
      kind: 'action',
      id: `arc-sweep-${arc.contour}-${arc.segment}`,
      label: t('scenes.arcSweepSegment', { index }),
      role: 'menuitemcheckbox',
      checked: arc.sweep,
      disabled: !arc.canToggleSweep,
      keepOpen: true,
      onSelect: () =>
        handlers.onSetArcFlags?.(vertex.primitiveId, arc.contour, arc.segment, {
          sweep: !arc.sweep,
        }),
    });
  }
  return items;
}
