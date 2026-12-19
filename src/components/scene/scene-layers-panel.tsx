'use client';

import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  ClipboardPaste,
  Copy,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import type { TranslationKey, TranslationVars } from '@/lib/i18n';
import {
  SCENE_LIMITS,
  selectionCount,
  type ScenePrimitive,
  type SceneRecord,
  type SceneSelection,
  type SceneToken,
  type SceneTokenKind,
} from '@/lib/scene';
import { cn } from '@/lib/utils';

import { KIND_LABELS, ROLE_LABELS } from './properties/fields';
import {
  primitiveLayerKey,
  tokenLayerKey,
  type LayerBlock,
  type LayerFocusRow,
  type LayerMoveDirection,
} from './scene-layer-model';
import { useSceneLayers, type SceneLayersRowApi } from './use-scene-layers';

/**
 * ─── LANDMARK: SCENE LAYERS PANEL ─────────────────────────────────────────
 * Вкладка «Слои» инспектора редактора (G5.1): плоский список сверху вниз
 * (верхний слой первым), группы — сворачиваемыми блоками, токены — отдельной
 * секцией. Строка выбирает объект на канвасе и наоборот: обычный клик берёт
 * фигуру или группу целиком, Ctrl/Cmd-клик — один элемент, Shift-клик —
 * диапазон; `Space` переключает, `Enter` на группе сворачивает её, `+`/`−` и
 * Alt+стрелки двигают выбранные слои, Alt+Shift+стрелки — в начало/конец.
 *
 * Скрытие, замок, переименование и эффекты — вне модели сцены: панель только
 * про порядок и выбор. Токены рисуются поверх карты по позиции и перекрытиям,
 * поэтому их порядок в списке — порядок данных, а не ручной z (подсказка в
 * секции). Группа перемещается как один блок, внутренний порядок сохраняется.
 */
export interface SceneLayersPanelProps {
  scene: SceneRecord;
  selection: SceneSelection;
  readOnly?: boolean;
  onSceneChange: (next: SceneRecord) => void;
  onSelect: (selection: SceneSelection) => void;
  onCopySelection?: () => void;
  onPasteSelection?: () => void;
}

type Translate = (key: TranslationKey, vars?: TranslationVars) => string;

interface RowContent {
  primary: string;
  secondary?: string;
  /** Полный текст для `title` и доступных имён кнопок строки. */
  title: string;
}

const TOKEN_KIND_LABELS: Record<SceneTokenKind, TranslationKey> = {
  pc: 'scenes.kindPc',
  npc: 'scenes.kindNpc',
  enemy: 'scenes.kindEnemy',
};

function primitiveRowContent(
  primitive: ScenePrimitive,
  t: Translate,
): RowContent {
  if (primitive.kind === 'label') {
    const text = primitive.text.trim() || t('scenes.toolLabel');
    return { primary: text, secondary: t(KIND_LABELS.label), title: text };
  }
  const role = t(ROLE_LABELS[primitive.role]);
  const kind = t(KIND_LABELS[primitive.kind]);
  const label = primitive.label?.trim();
  return {
    primary: role,
    secondary: label || kind,
    title: label ? `${role} — ${label}` : `${role} (${kind})`,
  };
}

function tokenRowContent(token: SceneToken, t: Translate): RowContent {
  const label = token.label.trim() || t('scenes.toolToken');
  return {
    primary: label,
    secondary: t(TOKEN_KIND_LABELS[token.kind]),
    title: label,
  };
}

function LayerMoveControls({
  readOnly,
  name,
  canMove,
  onMove,
}: {
  readOnly: boolean;
  name: string;
  canMove: (direction: LayerMoveDirection) => boolean;
  onMove: (direction: LayerMoveDirection) => void;
}) {
  const { t } = useTranslation();
  const items: ReadonlyArray<{
    direction: LayerMoveDirection;
    icon: typeof ArrowUp;
    label: TranslationKey;
    testId: string;
  }> = [
    {
      direction: 'forward',
      icon: ArrowUp,
      label: 'scenes.layerForward',
      testId: 'scene-layer-move-forward',
    },
    {
      direction: 'backward',
      icon: ArrowDown,
      label: 'scenes.layerBackward',
      testId: 'scene-layer-move-backward',
    },
    {
      direction: 'front',
      icon: ChevronsUp,
      label: 'scenes.layerToFront',
      testId: 'scene-layer-move-front',
    },
    {
      direction: 'back',
      icon: ChevronsDown,
      label: 'scenes.layerToBack',
      testId: 'scene-layer-move-back',
    },
  ];
  return (
    <span className="flex flex-none items-center gap-0">
      {items.map((item) => {
        const Icon = item.icon;
        const label = `${t(item.label)}: ${name}`;
        return (
          <Button
            key={item.direction}
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground h-6 w-6"
            disabled={readOnly || !canMove(item.direction)}
            aria-label={label}
            title={label}
            data-testid={item.testId}
            onClick={(event) => {
              event.stopPropagation();
              onMove(item.direction);
            }}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden />
          </Button>
        );
      })}
    </span>
  );
}

interface RowCommonProps {
  rowApi: SceneLayersRowApi;
  readOnly: boolean;
  activeRowKey: string | null;
}

/**
 * Строка дерева слоёв: общая разметка для фигур, участников группы и
 * токенов (различаются только данными и подписью).
 */
function LayerRowView({
  rowApi,
  readOnly,
  activeRowKey,
  row,
  content,
  showMoves = true,
  testId,
  primitiveId,
  tokenId,
  groupId,
  inGroup = false,
  dimmed = false,
}: RowCommonProps & {
  row: LayerFocusRow;
  content: RowContent;
  /** У участника группы кнопок нет: группа двигается блоком. */
  showMoves?: boolean;
  testId: string;
  primitiveId?: string;
  tokenId?: string;
  groupId?: string;
  inGroup?: boolean;
  dimmed?: boolean;
}) {
  const selected = rowApi.rowSelected(row);
  const active = activeRowKey === row.key;
  return (
    <div
      role="treeitem"
      aria-selected={selected}
      tabIndex={active ? 0 : -1}
      data-testid={testId}
      data-layer-key={row.key}
      data-layer-kind={row.kind}
      data-primitive-id={primitiveId}
      data-token-id={tokenId}
      data-layer-group={groupId}
      data-in-group={inGroup ? 'true' : undefined}
      data-active={active ? 'true' : undefined}
      title={content.title}
      className={cn(
        'group focus-visible:ring-ring flex min-h-7 items-center gap-1 rounded-md px-1 py-0.5 text-xs outline-none focus-visible:ring-2',
        selected && 'bg-primary/10',
        active && !selected && 'bg-accent/40',
        dimmed && 'italic',
      )}
      onClick={(event) => rowApi.onRowClick(event, row)}
      onFocus={(event) => rowApi.onRowFocus(row, event.nativeEvent)}
    >
      <span className="min-w-0 flex-1 truncate">
        <span
          data-layer-label=""
          className={cn('font-medium', selected && 'font-semibold')}
        >
          {content.primary}
        </span>
        {content.secondary ? (
          <span
            className={
              selected ? 'text-foreground/80' : 'text-muted-foreground'
            }
          >
            {' '}
            · {content.secondary}
          </span>
        ) : null}
      </span>
      {showMoves ? (
        <LayerMoveControls
          readOnly={readOnly}
          name={content.title}
          canMove={(direction) => rowApi.canMoveRow(row, direction)}
          onMove={(direction) => rowApi.moveRow(row, direction)}
        />
      ) : null}
    </div>
  );
}

function LayerPrimitiveRow({
  rowApi,
  readOnly,
  activeRowKey,
  row,
  content,
  showMoves = true,
}: RowCommonProps & {
  row: LayerFocusRow;
  content: RowContent;
  showMoves?: boolean;
}) {
  return (
    <LayerRowView
      rowApi={rowApi}
      readOnly={readOnly}
      activeRowKey={activeRowKey}
      row={row}
      content={content}
      showMoves={showMoves}
      testId="scene-layer-row"
      primitiveId={row.primitive?.id}
      groupId={row.groupId}
      inGroup={row.groupId !== undefined}
    />
  );
}

function LayerTokenRow({
  rowApi,
  readOnly,
  activeRowKey,
  token,
}: RowCommonProps & { token: SceneToken }) {
  const { t } = useTranslation();
  const row = rowApi.focusRows.find(
    (item) => item.key === tokenLayerKey(token.id),
  );
  if (!row) return null;
  return (
    <LayerRowView
      rowApi={rowApi}
      readOnly={readOnly}
      activeRowKey={activeRowKey}
      row={row}
      content={tokenRowContent(token, t)}
      testId="scene-layer-token"
      tokenId={token.id}
      dimmed={!token.visible}
    />
  );
}

function LayerGroupBlockView({
  rowApi,
  readOnly,
  activeRowKey,
  block,
}: RowCommonProps & { block: Extract<LayerBlock, { kind: 'group' }> }) {
  const { t } = useTranslation();
  const row = rowApi.focusRows.find((item) => item.key === block.key);
  if (!row) return null;
  const state = rowApi.blockState(block);
  const selected = state !== 'none';
  const active = activeRowKey === row.key;
  const collapsed = rowApi.collapsed.has(block.groupId);
  const name = t('scenes.layersGroup', { count: block.members.length });
  return (
    <div
      role="treeitem"
      aria-selected={selected}
      aria-expanded={!collapsed}
      tabIndex={active ? 0 : -1}
      data-testid="scene-layer-group"
      data-layer-key={row.key}
      data-layer-kind="group"
      data-group-id={block.groupId}
      data-partial={state === 'partial' ? 'true' : undefined}
      data-active={active ? 'true' : undefined}
      title={name}
      className={cn(
        'group focus-visible:ring-ring rounded-md text-xs outline-none focus-visible:ring-2',
        selected && 'bg-primary/10',
        active && !selected && 'bg-accent/40',
      )}
      onClick={(event) => rowApi.onRowClick(event, row)}
      onFocus={(event) => rowApi.onRowFocus(row, event.nativeEvent)}
    >
      <div className="flex min-h-7 items-center gap-1 px-1 py-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground h-5 w-5 flex-none"
          aria-label={
            collapsed
              ? t('scenes.layersExpandGroup')
              : t('scenes.layersCollapseGroup')
          }
          title={
            collapsed
              ? t('scenes.layersExpandGroup')
              : t('scenes.layersCollapseGroup')
          }
          aria-expanded={!collapsed}
          data-testid="scene-layer-group-toggle"
          onClick={(event) => {
            event.stopPropagation();
            rowApi.toggleGroup(block.groupId);
          }}
        >
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden />
          )}
        </Button>
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        <LayerMoveControls
          readOnly={readOnly}
          name={name}
          canMove={(direction) => rowApi.canMoveRow(row, direction)}
          onMove={(direction) => rowApi.moveRow(row, direction)}
        />
      </div>
      {collapsed ? null : (
        <div
          role="group"
          aria-label={name}
          className="border-border ml-3 border-l pl-1"
        >
          {block.members.map((member) => {
            const memberKey = primitiveLayerKey(member.id);
            const memberRow = rowApi.focusRows.find(
              (item) => item.key === memberKey,
            );
            if (!memberRow) return null;
            return (
              <LayerPrimitiveRow
                key={memberKey}
                rowApi={rowApi}
                readOnly={readOnly}
                activeRowKey={activeRowKey}
                row={memberRow}
                content={primitiveRowContent(member, t)}
                showMoves={false}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

export function SceneLayersPanel({
  scene,
  selection,
  readOnly = false,
  onSceneChange,
  onSelect,
  onCopySelection,
  onPasteSelection,
}: SceneLayersPanelProps) {
  const { t } = useTranslation();
  const { treeRef, rowApi, blocks, activeRowKey, onTreeKeyDown } =
    useSceneLayers({
      scene,
      selection,
      readOnly,
      onSceneChange,
      onSelect,
    });
  const hintId = 'scene-layers-hint';
  const hasObjects = scene.primitives.length > 0;
  const hasTokens = scene.tokens.length > 0;
  return (
    <div data-testid="scene-layers-panel" className="space-y-2">
      {!hasObjects && !hasTokens ? (
        <p
          className="text-muted-foreground rounded-md border border-dashed px-3 py-4 text-xs"
          data-testid="scene-layers-empty"
        >
          {t('scenes.layersEmpty')}
        </p>
      ) : (
        <div
          ref={treeRef}
          role="tree"
          aria-label={t('scenes.layersTreeLabel')}
          aria-multiselectable="true"
          aria-describedby={hintId}
          data-testid="scene-layers-tree"
          className="max-h-[calc(100dvh-22rem)] min-h-40 overflow-y-auto rounded-md border p-1"
          onKeyDown={onTreeKeyDown}
        >
          <div
            role="group"
            aria-label={`${t('scenes.layersObjectsLabel')} ${scene.primitives.length}/${SCENE_LIMITS.primitivesPerScene}`}
            data-testid="scene-layers-objects"
          >
            <div
              aria-hidden="true"
              className="text-muted-foreground flex items-center justify-between px-1 py-1 text-[11px] font-semibold tracking-wide uppercase"
            >
              <span>{t('scenes.layersObjectsLabel')}</span>
              <span
                className="tabular-nums"
                data-testid="scene-layers-objects-count"
              >
                {scene.primitives.length}/{SCENE_LIMITS.primitivesPerScene}
              </span>
            </div>
            {blocks.map((block) =>
              block.kind === 'group' ? (
                <LayerGroupBlockView
                  key={block.key}
                  rowApi={rowApi}
                  readOnly={readOnly}
                  activeRowKey={activeRowKey}
                  block={block}
                />
              ) : (
                <LayerPrimitiveRow
                  key={block.key}
                  rowApi={rowApi}
                  readOnly={readOnly}
                  activeRowKey={activeRowKey}
                  row={
                    rowApi.focusRows.find(
                      (row) => row.key === block.key,
                    ) as LayerFocusRow
                  }
                  content={primitiveRowContent(block.primitive, t)}
                />
              ),
            )}
            {!hasObjects ? (
              <p className="text-muted-foreground px-1 py-1 text-[11px]">
                {t('scenes.layersEmpty')}
              </p>
            ) : null}
          </div>
          <div
            role="group"
            aria-label={`${t('scenes.layersTokensLabel')} ${scene.tokens.length}/${SCENE_LIMITS.tokensPerScene}`}
            data-testid="scene-layers-tokens"
            className="border-border mt-1 border-t pt-1"
          >
            <div
              aria-hidden="true"
              className="text-muted-foreground flex items-center justify-between px-1 py-1 text-[11px] font-semibold tracking-wide uppercase"
            >
              <span>{t('scenes.layersTokensLabel')}</span>
              <span
                className="tabular-nums"
                data-testid="scene-layers-tokens-count"
              >
                {scene.tokens.length}/{SCENE_LIMITS.tokensPerScene}
              </span>
            </div>
            {[...scene.tokens].reverse().map((token) => (
              <LayerTokenRow
                key={token.id}
                rowApi={rowApi}
                readOnly={readOnly}
                activeRowKey={activeRowKey}
                token={token}
              />
            ))}
            {hasTokens ? (
              <p className="text-muted-foreground px-1 py-1 text-[11px] leading-snug">
                {t('scenes.layersTokensHint')}
              </p>
            ) : null}
          </div>
        </div>
      )}
      {onCopySelection || onPasteSelection ? (
        <div className="border-border flex flex-wrap items-center gap-1.5 border-t pt-2">
          {onCopySelection ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={readOnly || selectionCount(selection) === 0}
              onClick={onCopySelection}
              data-testid="scene-copy-selection"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden />
              {t('scenes.copySelection')}
            </Button>
          ) : null}
          {onPasteSelection ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={readOnly}
              onClick={onPasteSelection}
              data-testid="scene-paste-selection"
            >
              <ClipboardPaste className="h-3.5 w-3.5" aria-hidden />
              {t('scenes.pasteSelection')}
            </Button>
          ) : null}
        </div>
      ) : null}
      <p
        id={hintId}
        className="text-muted-foreground px-1 text-[11px] leading-snug"
      >
        {t('scenes.layersHint')}
      </p>
    </div>
  );
}
