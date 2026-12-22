import {
  labelTransformValue,
  SCENE_CELL_PX,
  SCENE_PALETTE,
  type LabelPlacement,
  type LabelTransformParts,
  type SceneRenderToken,
} from '@/lib/scene';

import { LabelLines, LabelTitle } from './scene-label-text';

/**
 * ─── LANDMARK: FLAT LABEL VIEW ────────────────────────────────────────────
 * Отрисовка подписей плоской карты: текст/строки, полный текст в
 * `aria-label` и `<title>` при переносе/усечении, выноски сдвинутых
 * подписей. Сама раскладка (перенос, приоритеты, 2D-разводка) живёт в
 * `label-layout.ts`, а позиции приходят из `buildFlatLabels` в `scene-svg`.
 * Вынесено из `scene-svg.tsx`, чтобы рендерер не рос сверх бюджета строк.
 */

const CELL = SCENE_CELL_PX;

export interface FlatLabelBase {
  key: string;
  kind: 'label' | 'zone' | 'token';
  primitiveId?: string;
  token?: SceneRenderToken;
  fontWeight: number;
  fill: string;
  opacity?: number;
  /**
   * Сцена на бумаге: подписи зон/меток получают тёмную обводку, а выноски —
   * тёмный цвет, иначе золото тонет в `paperBase` (1.65–1.95:1). У подписи
   * токена обводка есть всегда, флаг нужен ей только для выноски.
   */
  paper?: boolean;
  /**
   * Поворот/масштаб метки с матрицей. `scaleY` — модуль: отражение глифы не
   * зеркалит, а skew не переносится; кегль и `letterSpacing` уже умножены на
   * `scaleY`, горизонтальный масштаб добавляет `labelTransformValue`.
   */
  transform?: LabelTransformParts;
}

export interface FlatLabelEntry extends FlatLabelBase {
  placement: LabelPlacement;
}

/**
 * Обводка подписи поверх заливки (`paint-order="stroke"`): тот же цвет и
 * толщина, что у подписи токена, — на бумаге она даёт 6.5–7.5:1 вместо
 * 1.65–1.95:1. На тёмном камне обводку не добавляем, чтобы не менять
 * сложившуюся разметку и эталоны.
 */
function haloAttrs(onPaper: boolean | undefined) {
  if (!onPaper) return {};
  return {
    stroke: SCENE_PALETTE.tokenLabelHalo,
    strokeWidth: CELL * 0.06,
    paintOrder: 'stroke' as const,
  };
}

/**
 * Цвет выноски: на бумаге — тёмный, как обводка подписи; на тёмном камне
 * прежний светлый/золотой, чтобы выноска не терялась в фоне.
 */
function leaderStroke(entry: FlatLabelEntry): string {
  if (entry.paper) return SCENE_PALETTE.tokenLabelHalo;
  return entry.kind === 'token' && entry.token
    ? SCENE_PALETTE.tokenLabel
    : SCENE_PALETTE.zoneLabel;
}

export function FlatLabel({ entry }: { entry: FlatLabelEntry }) {
  const { placement } = entry;
  // Полный текст всегда в `aria-label`; при переносе/усечении добавляется
  // SVG-`<title>` с полным текстом для подсказки.
  const title = (
    <LabelTitle
      lines={placement.lines}
      truncated={placement.truncated}
      fullText={placement.fullText}
    />
  );
  if (entry.kind === 'token' && entry.token) {
    const token = entry.token;
    return (
      <text
        data-testid="token-label"
        x={placement.x}
        y={placement.y}
        fontSize={placement.fontSize}
        fontWeight={600}
        fill={SCENE_PALETTE.tokenLabel}
        stroke={SCENE_PALETTE.tokenLabelHalo}
        strokeWidth={CELL * 0.06}
        paintOrder="stroke"
        textAnchor="middle"
        data-token-label-for={token.id}
        data-label-moved={placement.moved ? 'true' : undefined}
        data-label-truncated={placement.truncated ? 'true' : undefined}
        data-label-unplaced={placement.unplaced ? 'true' : undefined}
        aria-label={placement.fullText}
        opacity={entry.opacity}
      >
        {title}
        <LabelLines
          lines={placement.lines}
          x={placement.x}
          y={placement.y}
          lineHeight={placement.lineHeight}
          baseline="alphabetic"
        />
      </text>
    );
  }
  const fontSize = placement.fontSize;
  if (entry.kind === 'label') {
    const transform = entry.transform
      ? labelTransformValue(entry.transform, placement.x, placement.y)
      : undefined;
    return (
      <g data-primitive-id={entry.primitiveId} data-primitive-kind="label">
        <text
          x={placement.x}
          y={placement.y}
          fontSize={fontSize}
          fontWeight={entry.fontWeight}
          letterSpacing={placement.letterSpacing}
          fill={entry.fill}
          {...haloAttrs(entry.paper)}
          textAnchor="middle"
          dominantBaseline="middle"
          opacity={entry.opacity}
          data-label-kind="label"
          data-label-moved={placement.moved ? 'true' : undefined}
          data-label-truncated={placement.truncated ? 'true' : undefined}
          data-label-unplaced={placement.unplaced ? 'true' : undefined}
          aria-label={placement.fullText}
          {...(transform === undefined ? {} : { transform })}
        >
          {title}
          <LabelLines
            lines={placement.lines}
            x={placement.x}
            y={placement.y}
            lineHeight={placement.lineHeight}
            baseline="middle"
          />
        </text>
      </g>
    );
  }
  return (
    <text
      x={placement.x}
      y={placement.y}
      fontSize={fontSize}
      fontWeight={entry.fontWeight}
      fill={entry.fill}
      {...haloAttrs(entry.paper)}
      textAnchor="middle"
      dominantBaseline="middle"
      data-label-kind="zone"
      data-label-moved={placement.moved ? 'true' : undefined}
      data-label-truncated={placement.truncated ? 'true' : undefined}
      data-label-unplaced={placement.unplaced ? 'true' : undefined}
      aria-label={placement.fullText}
    >
      {title}
      <LabelLines
        lines={placement.lines}
        x={placement.x}
        y={placement.y}
        lineHeight={placement.lineHeight}
        baseline="middle"
      />
    </text>
  );
}

export function FlatLabelLeader({ entry }: { entry: FlatLabelEntry }) {
  const leader = entry.placement.leader;
  if (!leader) return null;
  if (entry.kind === 'token' && entry.token) {
    return (
      <line
        data-testid="token-label-leader"
        data-token-label-for={entry.token.id}
        x1={leader.x1}
        y1={leader.y1}
        x2={leader.x2}
        y2={leader.y2}
        stroke={leaderStroke(entry)}
        strokeOpacity={0.7}
        strokeWidth={CELL * 0.04}
        strokeLinecap="round"
      />
    );
  }
  return (
    <line
      data-testid="zone-label-leader"
      data-label-for={entry.primitiveId}
      x1={leader.x1}
      y1={leader.y1}
      x2={leader.x2}
      y2={leader.y2}
      stroke={leaderStroke(entry)}
      strokeOpacity={0.7}
      strokeWidth={CELL * 0.04}
      strokeLinecap="round"
    />
  );
}
