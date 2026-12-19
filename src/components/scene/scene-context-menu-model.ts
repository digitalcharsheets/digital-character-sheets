import {
  ArrowDown,
  ArrowUp,
  BoxSelect,
  Copy,
  Group,
  HeartPulse,
  ListOrdered,
  Maximize2,
  Pencil,
  RotateCcw,
  Ruler,
  Settings2,
  Trash2,
  Ungroup,
  X,
  type LucideIcon,
} from 'lucide-react';

import {
  SCENE_ROLES,
  type SceneSelection,
  type SceneTool,
} from '@/components/scene/scene-editor-types';
import { groupSelectionFlags } from '@/components/scene/scene-group-selection';
import { canSelectTokenGroup } from '@/components/scene/scene-token-group-selection';
import { vertexMenuState } from '@/components/scene/scene-vertex-edit';
import {
  buildVertexArcEntries,
  buildVertexMenuEntries,
} from '@/components/scene/scene-vertex-menu';
import type { TranslationKey, TranslationVars } from '@/lib/i18n';
import {
  addInitiativeEntry,
  primitiveHasMatrix,
  primitiveIdsOf,
  removeInitiativeEntry,
  reorderToken,
  resetPrimitiveTransform,
  setInitiativeTurn,
  updateShapeDash,
  updateShapeOpacity,
  updateToken,
  updateTokenManualVitals,
  type ScenePoint,
  type ScenePrimitiveRole,
  type SceneRecord,
  type VertexPathArcFlags,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE CONTEXT MENU MODEL ───────────────────────────────────
 * Состав контекстного меню редактора сцены: общие действия, пустой канвас,
 * элементные меню фигуры/токена/подписи/группы и подменю роли, прозрачности,
 * HP и инициативы. Отдельный модуль, чтобы компонент меню оставался про
 * фокус/клавиатуру/позиционирование и не превышал бюджет строк.
 */

export type SceneContextMenuTarget = 'empty' | 'selection';

export type MenuView =
  'main' | 'role' | 'opacity' | 'hp' | 'initiative' | 'arc';

export type MenuEntry =
  | {
      kind: 'action';
      id: string;
      label: string;
      icon?: LucideIcon;
      checked?: boolean;
      role?: 'menuitem' | 'menuitemcheckbox' | 'menuitemradio';
      disabled?: boolean;
      keepOpen?: boolean;
      restoreFocus?: boolean;
      submenu?: MenuView;
      submenuValue?: string;
      onSelect: () => void;
    }
  | { kind: 'separator'; id: string };

export interface SceneContextMenuHandlers {
  onChange: (scene: SceneRecord) => void;
  onDuplicate?: () => void;
  onDeleteSelection?: () => void;
  onGroup?: () => void;
  onUngroup?: () => void;
  /** «Выбрать группу»: расширить выделение до полной токен-группы. */
  onSelectGroup?: () => void;
  onMoveLayer?: (direction: 'forward' | 'backward') => void;
  onApplyRole?: (role: ScenePrimitiveRole) => void;
  onOpenPanel?: (
    tab: 'properties' | 'scene' | 'initiative',
    focusSelector?: string,
  ) => void;
  onClearSelection?: () => void;
  onFitView?: () => void;
  onEditGeometry?: () => void;
  onEditLabel?: () => void;
  /** Vertex-действия: доступность считается из `vertexMenuState` (ops). */
  onAddVertex?: (primitiveId: string, point: ScenePoint) => void;
  onDeleteVertex?: (primitiveId: string, handleId: string) => void;
  onSetArcFlags?: (
    primitiveId: string,
    contour: number,
    segment: number,
    flags: VertexPathArcFlags,
  ) => void;
  /** Выбранная ручка и мировая точка меню; инструмент — для гейта «Выбор». */
  selectedHandleId?: string | null;
  worldPoint?: ScenePoint | null;
  tool?: SceneTool;
}

type Translate = (key: TranslationKey, vars?: TranslationVars) => string;

const ROLE_LABEL_KEYS: Record<
  ScenePrimitiveRole,
  | 'scenes.roleFloor'
  | 'scenes.roleWall'
  | 'scenes.roleDoor'
  | 'scenes.roleWater'
  | 'scenes.roleHazard'
  | 'scenes.roleDecor'
> = {
  floor: 'scenes.roleFloor',
  wall: 'scenes.roleWall',
  door: 'scenes.roleDoor',
  water: 'scenes.roleWater',
  hazard: 'scenes.roleHazard',
  decor: 'scenes.roleDecor',
};

const OPACITY_PRESETS = [1, 0.75, 0.5, 0.25] as const;

export function buildSceneMenuEntries({
  view,
  target,
  scene,
  selection,
  handlers,
  t,
}: {
  view: MenuView;
  target: SceneContextMenuTarget;
  scene: SceneRecord;
  selection: SceneSelection;
  handlers: SceneContextMenuHandlers;
  t: Translate;
}): MenuEntry[] {
  const tokenIds =
    target !== 'selection'
      ? []
      : selection?.kind === 'token'
        ? [selection.id]
        : selection?.kind === 'mixed'
          ? selection.tokenIds
          : [];
  const primitiveIds = target === 'selection' ? primitiveIdsOf(selection) : [];
  const singleToken =
    tokenIds.length === 1
      ? (scene.tokens.find((token) => token.id === tokenIds[0]) ?? null)
      : null;
  const singlePrimitive =
    primitiveIds.length === 1
      ? (scene.primitives.find(
          (primitive) => primitive.id === primitiveIds[0],
        ) ?? null)
      : null;
  const selectedPrimitives =
    primitiveIds.length > 0
      ? scene.primitives.filter((primitive) =>
          primitiveIds.includes(primitive.id),
        )
      : [];
  const selectedTokens =
    tokenIds.length > 0
      ? scene.tokens.filter((token) => tokenIds.includes(token.id))
      : [];
  const shapePrimitives = selectedPrimitives.filter(
    (primitive) => primitive.kind !== 'label',
  );
  const allShapesSelected =
    selectedPrimitives.length > 0 &&
    shapePrimitives.length === selectedPrimitives.length;
  const roleValue =
    singlePrimitive && singlePrimitive.kind !== 'label'
      ? t(ROLE_LABEL_KEYS[singlePrimitive.role])
      : undefined;
  const commonOpacity = (() => {
    if (selectedPrimitives.length === 0) return null;
    const first = selectedPrimitives[0].opacity;
    return selectedPrimitives.every((primitive) => primitive.opacity === first)
      ? first
      : null;
  })();
  const opacityValue =
    commonOpacity === null
      ? undefined
      : t('scenes.opacityValue', { percent: Math.round(commonOpacity * 100) });
  const dashChecked =
    allShapesSelected &&
    shapePrimitives.every((primitive) => primitive.dash === true);
  const initiativeEntry =
    singleToken && scene.initiative
      ? (scene.initiative.entries.find(
          (entry) => entry.tokenId === singleToken.id,
        ) ?? null)
      : null;
  const vertex =
    target === 'selection'
      ? vertexMenuState(scene, selection, {
          tool: handlers.tool ?? 'select',
          selectedHandleId: handlers.selectedHandleId ?? null,
          worldPoint: handlers.worldPoint ?? null,
        })
      : null;

  return (() => {
    if (view === 'main') {
      if (target === 'empty') {
        const items: MenuEntry[] = [];
        if (handlers.onClearSelection && selection) {
          items.push({
            kind: 'action',
            id: 'deselect',
            label: t('scenes.deselect'),
            icon: X,
            onSelect: handlers.onClearSelection,
          });
        }
        if (handlers.onFitView) {
          items.push({
            kind: 'action',
            id: 'fit',
            label: t('scenes.zoomFit'),
            icon: Maximize2,
            onSelect: handlers.onFitView,
          });
        }
        if (items.length > 0) items.push({ kind: 'separator', id: 'sep-1' });
        if (handlers.onOpenPanel) {
          items.push({
            kind: 'action',
            id: 'scene-properties',
            label: t('scenes.sceneProperties'),
            icon: Settings2,
            restoreFocus: false,
            onSelect: () => handlers.onOpenPanel?.('scene', '#scene-name'),
          });
        }
        return items;
      }

      return buildSelectionEntries();
    }

    if (view === 'role') return buildRoleEntries();
    if (view === 'opacity') return buildOpacityEntries();
    if (view === 'hp') return buildHpEntries();
    if (view === 'arc') {
      return vertex ? buildVertexArcEntries({ vertex, t, handlers }) : [];
    }
    return buildInitiativeEntries();

    // ─── Меню выделения ───────────────────────────────────────────────────
    function buildSelectionEntries(): MenuEntry[] {
      const items: MenuEntry[] = [];
      if (handlers.onDuplicate) {
        items.push({
          kind: 'action',
          id: 'duplicate',
          label: t('scenes.duplicate'),
          icon: Copy,
          onSelect: handlers.onDuplicate,
        });
      }
      if (handlers.onDeleteSelection) {
        items.push({
          kind: 'action',
          id: 'delete',
          label: t('scenes.deleteSelection'),
          icon: Trash2,
          onSelect: handlers.onDeleteSelection,
        });
      }
      // Группировка работает для фигур/меток и отдельно для токенов; группы
      // однородны, поэтому у смешанного выбора пункт «Сгруппировать» гаснет
      // (подсказку показывает тулбар/тост). «Разгруппировать» — пока среди
      // выбранных есть участник группы (в т.ч. одиночный выбор).
      const groupFlags = groupSelectionFlags(scene, selection);
      if (handlers.onGroup && primitiveIds.length + tokenIds.length >= 2) {
        items.push({
          kind: 'action',
          id: 'group',
          label: t('scenes.group'),
          icon: Group,
          disabled: !groupFlags.canGroup,
          onSelect: handlers.onGroup,
        });
      }
      if (handlers.onUngroup && groupFlags.canUngroup) {
        items.push({
          kind: 'action',
          id: 'ungroup',
          label: t('scenes.ungroup'),
          icon: Ungroup,
          onSelect: handlers.onUngroup,
        });
      }
      // «Выбрать группу» — для частично выбранной токен-группы (одиночный
      // токен в стопке, Ctrl+клик, Shift): расширяет выделение до состава.
      if (handlers.onSelectGroup && canSelectTokenGroup(scene, selection)) {
        items.push({
          kind: 'action',
          id: 'select-group',
          label: t('scenes.selectGroup'),
          icon: BoxSelect,
          onSelect: handlers.onSelectGroup,
        });
      }
      // Сброс — только у одиночной фигуры без группы и с действующей
      // матрицей: у группы участники могут быть повёрнуты по-разному, и
      // общий сброс потерял бы их трансформации. Меню не открывается в
      // read-only/run, поэтому отдельного флага не нужно.
      if (
        singlePrimitive &&
        tokenIds.length === 0 &&
        singlePrimitive.groupId === undefined &&
        primitiveHasMatrix(singlePrimitive)
      ) {
        const resetId = singlePrimitive.id;
        items.push({
          kind: 'action',
          id: 'reset-transform',
          label: t('scenes.resetTransform'),
          icon: RotateCcw,
          onSelect: () =>
            handlers.onChange(resetPrimitiveTransform(scene, resetId)),
        });
      }
      if (primitiveIds.length > 0 && handlers.onMoveLayer) {
        items.push({
          kind: 'action',
          id: 'layer-forward',
          label: t('scenes.layerForward'),
          icon: ArrowUp,
          onSelect: () => handlers.onMoveLayer?.('forward'),
        });
        items.push({
          kind: 'action',
          id: 'layer-backward',
          label: t('scenes.layerBackward'),
          icon: ArrowDown,
          onSelect: () => handlers.onMoveLayer?.('backward'),
        });
      } else if (singleToken) {
        items.push({
          kind: 'action',
          id: 'layer-forward',
          label: t('scenes.layerForward'),
          icon: ArrowUp,
          onSelect: () =>
            handlers.onChange(reorderToken(scene, singleToken.id, 'forward')),
        });
        items.push({
          kind: 'action',
          id: 'layer-backward',
          label: t('scenes.layerBackward'),
          icon: ArrowDown,
          onSelect: () =>
            handlers.onChange(reorderToken(scene, singleToken.id, 'backward')),
        });
      }

      const elementItems: MenuEntry[] = [];
      if (singleToken) {
        elementItems.push({
          kind: 'action',
          id: 'token-visible',
          label: t('scenes.visible'),
          role: 'menuitemcheckbox',
          checked: singleToken.visible,
          keepOpen: true,
          onSelect: () =>
            handlers.onChange(
              updateToken(scene, singleToken.id, {
                visible: !singleToken.visible,
              }),
            ),
        });
        elementItems.push({
          kind: 'action',
          id: 'token-show-hp',
          label: t('scenes.showHp'),
          role: 'menuitemcheckbox',
          checked: singleToken.showHp,
          keepOpen: true,
          onSelect: () =>
            handlers.onChange(
              updateToken(scene, singleToken.id, {
                showHp: !singleToken.showHp,
              }),
            ),
        });
        elementItems.push({
          kind: 'action',
          id: 'token-hp',
          label: t('scenes.vitalsLabel'),
          icon: HeartPulse,
          submenu: 'hp',
          submenuValue: singleToken.manualVitals
            ? `${singleToken.manualVitals.current}/${singleToken.manualVitals.max}`
            : undefined,
          onSelect: () => undefined,
        });
        elementItems.push({
          kind: 'action',
          id: 'token-initiative',
          label: t('scenes.initiative'),
          icon: ListOrdered,
          submenu: 'initiative',
          submenuValue:
            initiativeEntry === null
              ? undefined
              : String(initiativeEntry.value),
          onSelect: () => undefined,
        });
      }

      if (singlePrimitive && singlePrimitive.kind !== 'label') {
        if (
          (singlePrimitive.kind === 'rect' ||
            singlePrimitive.kind === 'ellipse') &&
          handlers.onEditGeometry
        ) {
          elementItems.push({
            kind: 'action',
            id: 'edit-geometry',
            label: t('scenes.editGeometry'),
            icon: Ruler,
            onSelect: handlers.onEditGeometry,
          });
        }
        if (vertex) {
          // «Добавить/удалить вершину» и «Флаги дуги» — в отдельном модуле,
          // чтобы модель меню оставалась в бюджете строк.
          elementItems.push(...buildVertexMenuEntries({ vertex, t, handlers }));
        }
        if (handlers.onApplyRole) {
          elementItems.push({
            kind: 'action',
            id: 'role',
            label: t('scenes.roleLabel'),
            icon: Ruler,
            submenu: 'role',
            submenuValue: roleValue,
            onSelect: () => undefined,
          });
        }
        elementItems.push({
          kind: 'action',
          id: 'opacity',
          label: t('scenes.opacity'),
          submenu: 'opacity',
          submenuValue: opacityValue,
          onSelect: () => undefined,
        });
        elementItems.push({
          kind: 'action',
          id: 'dashed',
          label: t('scenes.dashed'),
          role: 'menuitemcheckbox',
          checked: singlePrimitive.dash === true,
          keepOpen: true,
          onSelect: () =>
            handlers.onChange(
              updateShapeDash(scene, singlePrimitive.id, !singlePrimitive.dash),
            ),
        });
      } else if (singlePrimitive && singlePrimitive.kind === 'label') {
        if (handlers.onEditLabel) {
          elementItems.push({
            kind: 'action',
            id: 'edit-text',
            label: t('scenes.editText'),
            icon: Pencil,
            onSelect: handlers.onEditLabel,
          });
        }
        elementItems.push({
          kind: 'action',
          id: 'opacity',
          label: t('scenes.opacity'),
          submenu: 'opacity',
          submenuValue: opacityValue,
          onSelect: () => undefined,
        });
      } else if (!singleToken && !singlePrimitive) {
        // Группа: элементные действия только там, где они применимы.
        if (shapePrimitives.length > 0 && handlers.onApplyRole) {
          elementItems.push({
            kind: 'action',
            id: 'role',
            label: t('scenes.roleLabel'),
            icon: Ruler,
            submenu: 'role',
            onSelect: () => undefined,
          });
        }
        if (selectedPrimitives.length > 0) {
          elementItems.push({
            kind: 'action',
            id: 'opacity',
            label: t('scenes.opacity'),
            submenu: 'opacity',
            submenuValue: opacityValue,
            onSelect: () => undefined,
          });
        }
        if (allShapesSelected) {
          elementItems.push({
            kind: 'action',
            id: 'dashed',
            label: t('scenes.dashed'),
            role: 'menuitemcheckbox',
            checked: dashChecked,
            keepOpen: true,
            onSelect: () =>
              handlers.onChange(
                primitiveIds.reduce(
                  (current, id) => updateShapeDash(current, id, !dashChecked),
                  scene,
                ),
              ),
          });
        }
        if (selectedTokens.length > 0) {
          const allVisible = selectedTokens.every((token) => token.visible);
          const allShowHp = selectedTokens.every((token) => token.showHp);
          elementItems.push({
            kind: 'action',
            id: 'token-visible',
            label: t('scenes.visible'),
            role: 'menuitemcheckbox',
            checked: allVisible,
            keepOpen: true,
            onSelect: () =>
              handlers.onChange(
                selectedTokens.reduce(
                  (current, token) =>
                    updateToken(current, token.id, { visible: !allVisible }),
                  scene,
                ),
              ),
          });
          elementItems.push({
            kind: 'action',
            id: 'token-show-hp',
            label: t('scenes.showHp'),
            role: 'menuitemcheckbox',
            checked: allShowHp,
            keepOpen: true,
            onSelect: () =>
              handlers.onChange(
                selectedTokens.reduce(
                  (current, token) =>
                    updateToken(current, token.id, { showHp: !allShowHp }),
                  scene,
                ),
              ),
          });
        }
      }

      if (elementItems.length > 0) {
        if (items.length > 0) items.push({ kind: 'separator', id: 'sep-1' });
        items.push(...elementItems);
      }
      if (handlers.onOpenPanel) {
        if (items.length > 0) items.push({ kind: 'separator', id: 'sep-2' });
        items.push({
          kind: 'action',
          id: 'properties',
          label: t('scenes.openProperties'),
          icon: Settings2,
          restoreFocus: false,
          onSelect: () => {
            const focus =
              singleToken !== null
                ? '#token-label'
                : singlePrimitive !== null
                  ? singlePrimitive.kind === 'label'
                    ? '#label-opacity'
                    : '#primitive-opacity'
                  : undefined;
            handlers.onOpenPanel?.('properties', focus);
          },
        });
      }
      return items;
    }

    function buildRoleEntries(): MenuEntry[] {
      return SCENE_ROLES.map((role) => ({
        kind: 'action' as const,
        id: `role-${role}`,
        label: t(ROLE_LABEL_KEYS[role]),
        role: 'menuitemradio' as const,
        // Отметка — по выбранным фигурам: в смешанной группе с подписью
        // `allShapesSelected` ложно, но общая роль у фигур всё равно видна.
        checked:
          shapePrimitives.length > 0 &&
          shapePrimitives.every((primitive) => primitive.role === role),
        onSelect: () => handlers.onApplyRole?.(role),
      }));
    }

    function buildOpacityEntries(): MenuEntry[] {
      return OPACITY_PRESETS.map((value) => ({
        kind: 'action' as const,
        id: `opacity-${Math.round(value * 100)}`,
        label: t('scenes.opacityValue', {
          percent: Math.round(value * 100),
        }),
        role: 'menuitemradio' as const,
        checked: commonOpacity === value,
        onSelect: () =>
          handlers.onChange(
            primitiveIds.reduce(
              (current, id) => updateShapeOpacity(current, id, value),
              scene,
            ),
          ),
      }));
    }

    function buildHpEntries(): MenuEntry[] {
      if (!singleToken) return [];
      const items: MenuEntry[] = [];
      if (singleToken.characterId) {
        items.push({
          kind: 'action',
          id: 'hp-from-sheet',
          label: t('scenes.hpFromSheet'),
          icon: HeartPulse,
          disabled: true,
          onSelect: () => undefined,
        });
        if (handlers.onOpenPanel) {
          items.push({
            kind: 'action',
            id: 'hp-properties',
            label: t('scenes.openProperties'),
            icon: Settings2,
            restoreFocus: false,
            onSelect: () =>
              // У связанного с листом токена блока ручных виталий нет:
              // фокусируем подпись токена, а не несуществующее поле.
              handlers.onOpenPanel?.('properties', '#token-label'),
          });
        }
        return items;
      }
      if (handlers.onOpenPanel) {
        items.push({
          kind: 'action',
          id: 'hp-edit',
          label: t('scenes.hpEdit'),
          icon: Pencil,
          restoreFocus: false,
          onSelect: () =>
            handlers.onOpenPanel?.('properties', '#token-vitals-current'),
        });
      }
      const vitals = singleToken.manualVitals;
      if (vitals) {
        for (const amount of [1, 5]) {
          items.push({
            kind: 'action',
            id: `hp-damage-${amount}`,
            label: t('scenes.hpDamage', { amount }),
            keepOpen: true,
            onSelect: () =>
              handlers.onChange(
                updateTokenManualVitals(scene, singleToken.id, {
                  current: vitals.current - amount,
                }),
              ),
          });
        }
        for (const amount of [1, 5]) {
          items.push({
            kind: 'action',
            id: `hp-heal-${amount}`,
            label: t('scenes.hpHeal', { amount }),
            keepOpen: true,
            onSelect: () =>
              handlers.onChange(
                updateTokenManualVitals(scene, singleToken.id, {
                  current: vitals.current + amount,
                }),
              ),
          });
        }
      }
      return items;
    }

    function buildInitiativeEntries(): MenuEntry[] {
      if (!singleToken) return [];
      const items: MenuEntry[] = [];
      if (initiativeEntry) {
        items.push({
          kind: 'action',
          id: 'initiative-current',
          label: t('scenes.initiativeMakeCurrent'),
          disabled: scene.initiative?.turnTokenId === singleToken.id,
          onSelect: () =>
            handlers.onChange(setInitiativeTurn(scene, singleToken.id)),
        });
        items.push({
          kind: 'action',
          id: 'initiative-remove',
          label: t('scenes.initiativeRemove'),
          onSelect: () =>
            handlers.onChange(removeInitiativeEntry(scene, singleToken.id)),
        });
      } else {
        items.push({
          kind: 'action',
          id: 'initiative-add',
          label: t('scenes.initiativeAddToken'),
          onSelect: () =>
            handlers.onChange(addInitiativeEntry(scene, singleToken.id)),
        });
      }
      if (handlers.onOpenPanel) {
        items.push({ kind: 'separator', id: 'sep-1' });
        items.push({
          kind: 'action',
          id: 'initiative-open',
          label: t('scenes.openInitiative'),
          icon: ListOrdered,
          restoreFocus: false,
          onSelect: () => handlers.onOpenPanel?.('initiative'),
        });
      }
      return items;
    }
  })();
}
