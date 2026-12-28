'use client';

import type { ReactNode } from 'react';

import {
  BoxSelect,
  BrickWall,
  Circle,
  DoorOpen,
  Flower2,
  Group,
  Hand,
  LayoutGrid,
  Maximize2,
  Minus,
  MousePointer2,
  Pentagon,
  Redo2,
  Slice,
  Spline,
  Square,
  Tag,
  Trash2,
  TriangleAlert,
  Undo2,
  Ungroup,
  UserRound,
  Waves,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

import {
  SCENE_ROLES,
  type KnifeWindowSize,
  type SceneSelection,
  type SceneTool,
} from '@/components/scene/scene-editor-types';
import { isMixedSelection } from '@/components/scene/scene-group-selection';
import { selectedTokenGroup } from '@/components/scene/scene-token-group-selection';
import { vertexOverlayFor } from '@/components/scene/scene-vertex-edit';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/ui/info-tip';
import { useTranslation } from '@/context/language-context';
import type { TranslationKey } from '@/lib/i18n';
import {
  primitiveIdsOf,
  tokenIdsOf,
  type KnifeMode,
  type ScenePrimitiveRole,
  type SceneRecord,
  type SceneTokenKind,
  type SceneTokenSize,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SCENE TOOLBAR ──────────────────────────────────────────────
 * Две строки: сверху секции инструментов, снизу — контекст выбранного
 * инструмента; жесты и режим конкретного инструмента живут в контексте.
 */

const INTERACTION_TOOLS: readonly SceneTool[] = ['select', 'hand', 'marquee'];
const SHAPE_TOOLS: readonly SceneTool[] = [
  'rect',
  'ellipse',
  'polygon',
  'line',
  'curve',
  'knife',
  'label',
];
const SURFACE_TOOLS: readonly SceneTool[] = [
  'rect',
  'ellipse',
  'polygon',
  'line',
  'curve',
];

const TOOL_META: Record<
  SceneTool,
  { icon: typeof Square; label: TranslationKey }
> = {
  select: { icon: MousePointer2, label: 'scenes.toolSelect' },
  hand: { icon: Hand, label: 'scenes.toolHand' },
  marquee: { icon: BoxSelect, label: 'scenes.toolMarquee' },
  rect: { icon: Square, label: 'scenes.toolRect' },
  ellipse: { icon: Circle, label: 'scenes.toolEllipse' },
  polygon: { icon: Pentagon, label: 'scenes.toolPolygon' },
  line: { icon: Minus, label: 'scenes.toolLine' },
  curve: { icon: Spline, label: 'scenes.toolCurve' },
  knife: { icon: Slice, label: 'scenes.toolKnife' },
  label: { icon: Tag, label: 'scenes.toolLabel' },
  token: { icon: UserRound, label: 'scenes.toolToken' },
};

const ROLE_META: Record<
  ScenePrimitiveRole,
  { icon: typeof Square; label: TranslationKey }
> = {
  floor: { icon: LayoutGrid, label: 'scenes.roleFloor' },
  wall: { icon: BrickWall, label: 'scenes.roleWall' },
  door: { icon: DoorOpen, label: 'scenes.roleDoor' },
  water: { icon: Waves, label: 'scenes.roleWater' },
  hazard: { icon: TriangleAlert, label: 'scenes.roleHazard' },
  decor: { icon: Flower2, label: 'scenes.roleDecor' },
};

const CONTEXT_LABEL: Record<SceneTool, TranslationKey> = {
  select: 'scenes.selectionActions',
  marquee: 'scenes.selectionActions',
  hand: 'scenes.toolbarZoom',
  rect: 'scenes.roleLabel',
  ellipse: 'scenes.roleLabel',
  polygon: 'scenes.roleLabel',
  line: 'scenes.roleLabel',
  curve: 'scenes.roleLabel',
  knife: 'scenes.toolKnife',
  label: 'scenes.toolLabel',
  token: 'scenes.toolToken',
};

const LABEL_SIZES: ReadonlyArray<{
  value: number;
  label: TranslationKey;
  testId: string;
}> = [
  { value: 0.75, label: 'scenes.labelSizeS', testId: 'scene-label-size-s' },
  { value: 1, label: 'scenes.labelSizeM', testId: 'scene-label-size-m' },
  { value: 1.5, label: 'scenes.labelSizeL', testId: 'scene-label-size-l' },
];

const LABEL_OPACITIES: ReadonlyArray<{
  value: number;
  label: TranslationKey;
  testId: string;
}> = [
  { value: 1, label: 'scenes.opacity100', testId: 'scene-label-opacity-100' },
  { value: 0.75, label: 'scenes.opacity75', testId: 'scene-label-opacity-75' },
  { value: 0.5, label: 'scenes.opacity50', testId: 'scene-label-opacity-50' },
];

const TOKEN_KINDS: ReadonlyArray<{
  value: SceneTokenKind;
  label: TranslationKey;
  testId: string;
}> = [
  { value: 'pc', label: 'scenes.kindPc', testId: 'scene-token-kind-pc' },
  { value: 'npc', label: 'scenes.kindNpc', testId: 'scene-token-kind-npc' },
  {
    value: 'enemy',
    label: 'scenes.kindEnemy',
    testId: 'scene-token-kind-enemy',
  },
];

const TOKEN_SIZES: ReadonlyArray<{
  value: SceneTokenSize;
  label: TranslationKey;
  testId: string;
}> = [
  { value: 1, label: 'scenes.size1', testId: 'scene-token-size-1' },
  { value: 2, label: 'scenes.size2', testId: 'scene-token-size-2' },
  { value: 3, label: 'scenes.size3', testId: 'scene-token-size-3' },
];

const HAND_ZOOM_PRESETS: readonly number[] = [25, 50, 100, 150, 200];
const KNIFE_WINDOW_SIZES: readonly KnifeWindowSize[] = [1, 2, 3];

export interface SceneToolbarProps {
  tool: SceneTool;
  role: ScenePrimitiveRole;
  selection: SceneSelection;
  canSelectAll: boolean;
  canInvertSelection: boolean;
  onToolChange: (tool: SceneTool) => void;
  onRoleChange: (role: ScenePrimitiveRole) => void;
  onSelectAll: () => void;
  onInvertSelection: () => void;
  onClearSelection: () => void;
  onDeleteSelection: () => void;
  /** Группировка доступна, только когда выбрано ≥2 фигур не из одной группы. */
  canGroup: boolean;
  canUngroup: boolean;
  onGroupSelection: () => void;
  onUngroupSelection: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** В мастерской история живёт в общей шапке, тулбар её не дублирует. */
  hideHistory?: boolean;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
  /** Пресет масштаба из второй строки «Руки», в процентах. */
  onZoomTo: (percent: number) => void;
  knifeMode: KnifeMode;
  onKnifeModeChange: (mode: KnifeMode) => void;
  knifeWindowSize: KnifeWindowSize;
  onKnifeWindowSizeChange: (size: KnifeWindowSize) => void;
  labelSize: number;
  onLabelSizeChange: (size: number) => void;
  labelOpacity: number;
  onLabelOpacityChange: (opacity: number) => void;
  tokenKind: SceneTokenKind;
  onTokenKindChange: (kind: SceneTokenKind) => void;
  tokenSize: SceneTokenSize;
  onTokenSizeChange: (size: SceneTokenSize) => void;
  /** Замкнут ли контур новой кривой; переключатель во второй строке. */
  curveClosed: boolean;
  onCurveClosedChange: (closed: boolean) => void;
  /** Сцена для подсказки о ручках вершин (необязательна: тесты тулбара). */
  scene?: SceneRecord | null;
  readOnly?: boolean;
}

function ToolbarSeparator() {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      data-testid="scene-toolbar-separator"
      className="bg-border mx-0.5 h-6 w-px"
    />
  );
}

function ToolbarSection({
  id,
  label,
  nowrap,
  children,
}: {
  id: string;
  label: string;
  nowrap?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-testid={`scene-toolbar-section-${id}`}
      className={`flex items-center gap-0.5 ${nowrap ? 'flex-nowrap' : 'flex-wrap'}`}
    >
      {children}
    </div>
  );
}

function ToolButton({
  id,
  active,
  disabled,
  onSelect,
}: {
  id: SceneTool;
  active: boolean;
  disabled: boolean;
  onSelect: (tool: SceneTool) => void;
}) {
  const { t } = useTranslation();
  const { icon: Icon, label } = TOOL_META[id];
  return (
    <Button
      type="button"
      variant={active ? 'secondary' : 'ghost'}
      size="sm"
      aria-label={t(label)}
      aria-pressed={active}
      disabled={disabled}
      data-testid={`scene-tool-${id}`}
      onClick={() => onSelect(id)}
      className={cn('gap-1 px-1.5', active && 'font-semibold')}
    >
      <Icon className="h-4 w-4" aria-hidden />
      <span className="hidden sm:inline">{t(label)}</span>
    </Button>
  );
}

export function SceneToolbar({
  tool,
  role,
  selection,
  canSelectAll,
  canInvertSelection,
  onToolChange,
  onRoleChange,
  onSelectAll,
  onInvertSelection,
  onClearSelection,
  onDeleteSelection,
  canGroup,
  canUngroup,
  onGroupSelection,
  onUngroupSelection,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  hideHistory = false,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomFit,
  onZoomTo,
  knifeMode,
  onKnifeModeChange,
  knifeWindowSize,
  onKnifeWindowSizeChange,
  labelSize,
  onLabelSizeChange,
  labelOpacity,
  onLabelOpacityChange,
  tokenKind,
  onTokenKindChange,
  tokenSize,
  onTokenSizeChange,
  curveClosed,
  onCurveClosedChange,
  scene = null,
  readOnly = false,
}: SceneToolbarProps) {
  const { t } = useTranslation();
  const isSelectionTool = tool === 'select' || tool === 'marquee';
  const isSurfaceTool = SURFACE_TOOLS.includes(tool);
  // Выделен одиночный polygon/polyline/path/arc: вторая строка подсказывает
  // жесты ручек вершин (общая подсказка канваса остаётся для выбора/рисования).
  const vertexOverlay =
    !readOnly && scene ? vertexOverlayFor(scene, selection, { tool }) : null;
  const vertexHint = vertexOverlay
    ? t(vertexOverlay.kind === 'arc' ? 'scenes.arcHint' : 'scenes.vertexHint')
    : null;
  // Смешанный выбор (фигуры + токены) не группируется: вторая строка
  // объясняет отказ, а для выбранной токен-группы показывает её размер.
  const mixedSelection = isMixedSelection(selection);
  const tokenGroup =
    !readOnly && scene ? selectedTokenGroup(scene, selection) : null;
  const tokenOnly =
    tokenIdsOf(selection).length > 0 && primitiveIdsOf(selection).length === 0;
  const groupTitle = mixedSelection
    ? t('scenes.groupMixedHint')
    : tokenOnly
      ? t('scenes.tokenGroupHint')
      : t('scenes.groupHint');

  // Масштаб живёт во второй строке справа: так пять секций не переносятся
  // на третью строку на 1440; в readOnly (без второй строки) он остаётся в первой.
  const zoomControls = (
    <>
      <ToolbarSeparator />
      <ToolbarSection id="zoom" label={t('scenes.toolbarZoom')} nowrap>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={readOnly}
          onClick={onZoomOut}
          aria-label={t('scenes.zoomOut')}
          title={t('scenes.zoomOut')}
          data-testid="scene-zoom-out"
        >
          <ZoomOut className="h-4 w-4" aria-hidden />
        </Button>
        <span
          className="text-muted-foreground text-11px w-10 text-center tabular-nums"
          data-testid="scene-zoom-value"
        >
          {Math.round(zoom * 100)}%
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={readOnly}
          onClick={onZoomIn}
          aria-label={t('scenes.zoomIn')}
          title={t('scenes.zoomIn')}
          data-testid="scene-zoom-in"
        >
          <ZoomIn className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={readOnly}
          onClick={onZoomFit}
          aria-label={t('scenes.zoomFit')}
          title={t('scenes.zoomFit')}
          data-testid="scene-zoom-fit"
        >
          <Maximize2 className="h-4 w-4" aria-hidden />
        </Button>
      </ToolbarSection>
    </>
  );

  return (
    <div
      className="border-border bg-card flex flex-col gap-1 rounded-lg border p-1.5"
      data-testid="scene-toolbar"
    >
      <div
        role="toolbar"
        aria-label={t('scenes.title')}
        className="flex flex-wrap items-center gap-0.5"
      >
        <ToolbarSection id="interaction" label={t('scenes.toolbarInteraction')}>
          {INTERACTION_TOOLS.map((id) => (
            <ToolButton
              key={id}
              id={id}
              active={tool === id}
              disabled={readOnly}
              onSelect={onToolChange}
            />
          ))}
        </ToolbarSection>
        <ToolbarSeparator />
        <ToolbarSection id="shapes" label={t('scenes.toolbarShapes')}>
          {SHAPE_TOOLS.map((id) => (
            <ToolButton
              key={id}
              id={id}
              active={tool === id}
              disabled={readOnly}
              onSelect={onToolChange}
            />
          ))}
        </ToolbarSection>
        <ToolbarSeparator />
        <ToolbarSection id="token" label={t('scenes.toolToken')}>
          <ToolButton
            id="token"
            active={tool === 'token'}
            disabled={readOnly}
            onSelect={onToolChange}
          />
        </ToolbarSection>
        {hideHistory ? null : (
          <>
            <ToolbarSeparator />
            <ToolbarSection id="history" label={t('scenes.toolbarHistory')}>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={readOnly || !canUndo}
                onClick={onUndo}
                aria-label={t('scenes.undo')}
                title={t('scenes.undo')}
                data-testid="scene-undo"
              >
                <Undo2 className="h-4 w-4" aria-hidden />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={readOnly || !canRedo}
                onClick={onRedo}
                aria-label={t('scenes.redo')}
                title={t('scenes.redo')}
                data-testid="scene-redo"
              >
                <Redo2 className="h-4 w-4" aria-hidden />
              </Button>
            </ToolbarSection>
          </>
        )}
        {readOnly ? zoomControls : null}
      </div>

      {readOnly ? null : (
        <div
          role="group"
          aria-label={t(CONTEXT_LABEL[tool])}
          data-testid="scene-toolbar-context"
          className="border-border/60 flex items-center gap-1 border-t pt-1"
        >
          <div className="flex min-w-0 flex-1 [scrollbar-width:none] items-center gap-1 overflow-x-auto [&::-webkit-scrollbar]:hidden">
            {isSelectionTool ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canSelectAll}
                  data-testid="scene-select-all"
                  onClick={onSelectAll}
                >
                  {t('scenes.selectAll')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canInvertSelection}
                  data-testid="scene-invert-selection"
                  onClick={onInvertSelection}
                >
                  {t('scenes.invertSelection')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={selection === null}
                  data-testid="scene-clear-selection"
                  onClick={onClearSelection}
                >
                  {t('scenes.deselect')}
                </Button>
                {selection === null ? null : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="scene-delete-selection"
                    onClick={onDeleteSelection}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    {t('scenes.deleteSelection')}
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canGroup}
                  title={groupTitle}
                  data-testid="scene-group-selection"
                  onClick={onGroupSelection}
                >
                  <Group className="h-3.5 w-3.5" aria-hidden />
                  {t('scenes.group')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canUngroup}
                  title={groupTitle}
                  data-testid="scene-ungroup-selection"
                  onClick={onUngroupSelection}
                >
                  <Ungroup className="h-3.5 w-3.5" aria-hidden />
                  {t('scenes.ungroup')}
                </Button>
                {mixedSelection ? (
                  <span
                    className="text-muted-foreground text-11px min-w-0 flex-1 px-1 leading-tight"
                    data-testid="scene-group-mixed-hint"
                  >
                    {t('scenes.groupMixedHint')}
                  </span>
                ) : tokenGroup ? (
                  <span
                    className="text-muted-foreground text-11px min-w-0 flex-1 px-1 leading-tight"
                    data-testid="scene-token-group-hint"
                  >
                    {t('scenes.tokenGroupLabel', {
                      count: tokenGroup.members.length,
                    })}
                  </span>
                ) : vertexHint ? (
                  /* Длинная подсказка о ручках не помещается в строку и
                   раздувала её до девяти строк; тот же текст живёт в
                   InfoTip и раскрывается по клику/Enter. */
                  <InfoTip
                    label={t('scenes.vertexHandlesLabel')}
                    testId="scene-vertex-hint"
                    side="bottom"
                    align="start"
                  >
                    {vertexHint}
                  </InfoTip>
                ) : null}
              </>
            ) : null}

            {tool === 'hand' ? (
              <>
                <span className="text-muted-foreground text-11px px-1 uppercase">
                  {t('scenes.handZoomPresets')}
                </span>
                {HAND_ZOOM_PRESETS.map((percent) => {
                  const active = Math.round(zoom * 100) === percent;
                  return (
                    <Button
                      key={percent}
                      type="button"
                      size="sm"
                      variant={active ? 'secondary' : 'ghost'}
                      aria-pressed={active}
                      data-testid={`scene-hand-zoom-${percent}`}
                      onClick={() => onZoomTo(percent)}
                    >
                      {t('scenes.zoomPercent', { percent })}
                    </Button>
                  );
                })}
              </>
            ) : null}

            {isSurfaceTool ? (
              <>
                <span className="text-muted-foreground text-11px px-1 uppercase">
                  {t('scenes.roleLabel')}
                </span>
                {SCENE_ROLES.map((item) => {
                  const meta = ROLE_META[item];
                  const Icon = meta.icon;
                  return (
                    <Button
                      key={item}
                      type="button"
                      variant={role === item ? 'secondary' : 'ghost'}
                      size="sm"
                      aria-label={t(meta.label)}
                      aria-pressed={role === item}
                      title={t(meta.label)}
                      data-testid={`scene-role-${item}`}
                      onClick={() => onRoleChange(item)}
                      className="gap-1"
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden />
                      <span className="hidden md:inline">{t(meta.label)}</span>
                    </Button>
                  );
                })}
                {tool === 'curve' ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={curveClosed ? 'secondary' : 'ghost'}
                    aria-pressed={curveClosed}
                    data-testid="scene-curve-closed"
                    onClick={() => onCurveClosedChange(!curveClosed)}
                  >
                    {t('scenes.curveClosed')}
                  </Button>
                ) : null}
              </>
            ) : null}

            {tool === 'knife' ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant={knifeMode === 'split' ? 'secondary' : 'ghost'}
                  aria-pressed={knifeMode === 'split'}
                  data-testid="scene-knife-mode-split"
                  onClick={() => onKnifeModeChange('split')}
                >
                  {t('scenes.knifeModeSplit')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={knifeMode === 'window' ? 'secondary' : 'ghost'}
                  aria-pressed={knifeMode === 'window'}
                  data-testid="scene-knife-mode-window"
                  onClick={() => onKnifeModeChange('window')}
                >
                  {t('scenes.knifeModeWindow')}
                </Button>
                {knifeMode === 'window' ? (
                  <>
                    <span
                      className="text-muted-foreground text-11px px-1 uppercase"
                      data-testid="scene-knife-window-size"
                    >
                      {t('scenes.knifeWindowSize')}
                    </span>
                    {KNIFE_WINDOW_SIZES.map((size) => (
                      <Button
                        key={size}
                        type="button"
                        size="sm"
                        variant={
                          knifeWindowSize === size ? 'secondary' : 'ghost'
                        }
                        aria-pressed={knifeWindowSize === size}
                        data-testid={`scene-knife-window-${size}`}
                        onClick={() => onKnifeWindowSizeChange(size)}
                      >
                        {size}
                      </Button>
                    ))}
                  </>
                ) : null}
                {/* Подсказка занимает остаток строки и переносится по словам:
                  иначе длинный текст выталкивал бы масштаб на новую строку. */}
                <span
                  className="text-muted-foreground text-11px min-w-0 flex-1 px-1 leading-tight"
                  data-testid="scene-knife-hint"
                >
                  {knifeMode === 'window'
                    ? t('scenes.knifeWindowHint')
                    : t('scenes.knifeHint')}
                </span>
              </>
            ) : null}

            {tool === 'label' ? (
              <>
                <span className="text-muted-foreground text-11px px-1 uppercase">
                  {t('scenes.labelSize')}
                </span>
                {LABEL_SIZES.map((item) => (
                  <Button
                    key={item.testId}
                    type="button"
                    size="sm"
                    variant={labelSize === item.value ? 'secondary' : 'ghost'}
                    aria-pressed={labelSize === item.value}
                    data-testid={item.testId}
                    onClick={() => onLabelSizeChange(item.value)}
                  >
                    {t(item.label)}
                  </Button>
                ))}
                <span className="text-muted-foreground text-11px px-1 uppercase">
                  {t('scenes.opacity')}
                </span>
                {LABEL_OPACITIES.map((item) => (
                  <Button
                    key={item.testId}
                    type="button"
                    size="sm"
                    variant={
                      labelOpacity === item.value ? 'secondary' : 'ghost'
                    }
                    aria-pressed={labelOpacity === item.value}
                    title={t('scenes.opacityValue', {
                      percent: Math.round(item.value * 100),
                    })}
                    data-testid={item.testId}
                    onClick={() => onLabelOpacityChange(item.value)}
                  >
                    {t(item.label)}
                  </Button>
                ))}
              </>
            ) : null}

            {tool === 'token' ? (
              <>
                <span className="text-muted-foreground text-11px px-1 uppercase">
                  {t('scenes.tokenKind')}
                </span>
                {TOKEN_KINDS.map((item) => (
                  <Button
                    key={item.testId}
                    type="button"
                    size="sm"
                    variant={tokenKind === item.value ? 'secondary' : 'ghost'}
                    aria-pressed={tokenKind === item.value}
                    data-testid={item.testId}
                    onClick={() => onTokenKindChange(item.value)}
                  >
                    {t(item.label)}
                  </Button>
                ))}
                <span className="text-muted-foreground text-11px px-1 uppercase">
                  {t('scenes.tokenSize')}
                </span>
                {TOKEN_SIZES.map((item) => (
                  <Button
                    key={item.testId}
                    type="button"
                    size="sm"
                    variant={tokenSize === item.value ? 'secondary' : 'ghost'}
                    aria-pressed={tokenSize === item.value}
                    data-testid={item.testId}
                    onClick={() => onTokenSizeChange(item.value)}
                  >
                    {t(item.label)}
                  </Button>
                ))}
              </>
            ) : null}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {zoomControls}
          </div>
        </div>
      )}
    </div>
  );
}
