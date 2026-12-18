import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { DioramaSvg } from '@/components/scene/diorama-svg';
import { SceneSvg } from '@/components/scene/scene-svg';
import {
  estimateLabelWidth,
  labelBoxesOverlap,
  toRenderModelFromRecord,
  type LabelBox,
  type SceneRecord,
} from '@/lib/scene';

/**
 * ─── LANDMARK: LABEL MARKUP PROBE ─────────────────────────────────────────
 * Разбор отрисованных подписей из SVG-разметки для проверок R-14: текст,
 * строки (`<tspan>`), кегль, флаги `moved`/`truncated`/`unplaced`, `title` и
 * `aria-label`, плюс рамка подписи по тем же правилам, что у `label-layout`.
 * Нужен, чтобы тест фикстур проверял именно то, что попало в DOM, а не
 * только промежуточные данные раскладки.
 */

export interface RenderedLabel {
  kind: 'label' | 'zone' | 'token';
  text: string;
  lines: string[];
  title: string | null;
  ariaLabel: string | null;
  x: number;
  y: number;
  fontSize: number;
  letterSpacing: number;
  moved: boolean;
  truncated: boolean;
  unplaced: boolean;
  box: LabelBox;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#x27;|&#39;/gu, "'")
    .replace(/&amp;/gu, '&');
}

function attr(attrs: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}="([^"]*)"`, 'u').exec(attrs);
  return match ? decodeEntities(match[1]) : undefined;
}

function numberAttr(attrs: string, name: string, fallback = 0): number {
  const raw = attr(attrs, name);
  const value = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Все `<text>`-подписи разметки. Служебные тексты без подписи (инициалы
 * стендика, заголовок сцены) не имеют ни `data-testid`, ни `data-label-kind`
 * и пропускаются.
 */
export function parseRenderedLabels(markup: string): RenderedLabel[] {
  const labels: RenderedLabel[] = [];
  const pattern = /<text\b([^>]*)>([\s\S]*?)<\/text>/gu;
  for (const match of markup.matchAll(pattern)) {
    const attrs = match[1];
    const inner = match[2];
    const token =
      attr(attrs, 'data-testid') === 'token-label' ||
      attr(attrs, 'data-testid') === 'diorama-token-label';
    const labelKind = attr(attrs, 'data-label-kind');
    if (!token && labelKind === undefined) continue;
    const titleMatch = /<title>([\s\S]*?)<\/title>/u.exec(inner);
    const title = titleMatch ? decodeEntities(titleMatch[1]) : null;
    const body = inner.replace(/<title>[\s\S]*?<\/title>/gu, '');
    const tspanMatches = [
      ...body.matchAll(/<tspan\b[^>]*>([\s\S]*?)<\/tspan>/gu),
    ];
    const lines =
      tspanMatches.length > 0
        ? tspanMatches.map((item) => decodeEntities(item[1]))
        : [decodeEntities(body.replace(/<[^>]+>/gu, ''))];
    const kind: RenderedLabel['kind'] = token
      ? 'token'
      : labelKind === 'label'
        ? 'label'
        : 'zone';
    const x = numberAttr(attrs, 'x');
    const y = numberAttr(attrs, 'y');
    const fontSize = numberAttr(attrs, 'font-size');
    const letterSpacing = numberAttr(attrs, 'letter-spacing', 0);
    const text = title ?? lines.join(' ');
    const lineHeight = fontSize * 1.25;
    const height = lineHeight * lines.length;
    // Как в `label-layout`: у токена базовая линия первой строки на якоре,
    // у зон/меток блок центрирован на якоре.
    const top =
      kind === 'token'
        ? height - fontSize * 0.3 - (lines.length - 1) * lineHeight
        : height / 2;
    let width = 0;
    for (const line of lines) {
      width = Math.max(
        width,
        estimateLabelWidth(line, fontSize, letterSpacing),
      );
    }
    labels.push({
      kind,
      text,
      lines,
      title,
      ariaLabel: attr(attrs, 'aria-label') ?? null,
      x,
      y,
      fontSize,
      letterSpacing,
      moved: attr(attrs, 'data-label-moved') === 'true',
      truncated: attr(attrs, 'data-label-truncated') === 'true',
      unplaced: attr(attrs, 'data-label-unplaced') === 'true',
      box: {
        left: x - width / 2,
        right: x + width / 2,
        top: y - top,
        bottom: y - top + height,
      },
    });
  }
  return labels;
}

/** Пары подписей, чьи рамки пересекаются (без зазора). */
export function overlappingLabelPairs(
  labels: readonly RenderedLabel[],
): Array<[RenderedLabel, RenderedLabel]> {
  const pairs: Array<[RenderedLabel, RenderedLabel]> = [];
  for (let left = 0; left < labels.length; left += 1) {
    for (let right = left + 1; right < labels.length; right += 1) {
      if (labelBoxesOverlap(labels[left].box, labels[right].box)) {
        pairs.push([labels[left], labels[right]]);
      }
    }
  }
  return pairs;
}

/** Проверка «наложений нет или зафиксирован unplaced»: каждая пара с unplaced. */
export function assertOverlapsOnlyUnplaced(
  labels: readonly RenderedLabel[],
): number {
  const pairs = overlappingLabelPairs(labels);
  const bad = pairs.filter(
    ([first, second]) => !first.unplaced && !second.unplaced,
  );
  if (bad.length > 0) {
    const names = bad
      .map(([first, second]) => `${first.text} × ${second.text}`)
      .join(', ');
    throw new Error(`подписи перекрываются без unplaced: ${names}`);
  }
  return pairs.length;
}

/** Число подписей, не нашедших места в кадре. */
export function countRenderedUnplaced(
  labels: readonly RenderedLabel[],
): number {
  return labels.filter((label) => label.unplaced).length;
}

/** Отрисовка flat-карты фикстуры в строку SVG. */
export function renderFlatRecord(record: SceneRecord): string {
  return renderToStaticMarkup(
    createElement(SceneSvg, { scene: toRenderModelFromRecord(record) }),
  );
}

/** Отрисовка диорамы фикстуры в строку SVG. */
export function renderDioramaRecord(record: SceneRecord): string {
  return renderToStaticMarkup(
    createElement(DioramaSvg, { scene: toRenderModelFromRecord(record) }),
  );
}

/** `viewBox` из разметки (`''`, если атрибута нет). */
export function markupViewBox(markup: string): string {
  return /<svg viewBox="([^"]+)"/u.exec(markup)?.[1] ?? '';
}

/** Все подписи несут полный текст в `aria-label` (ничего не потеряно). */
export function assertFullTexts(
  labels: readonly RenderedLabel[],
  texts: readonly string[],
): void {
  const aria = new Set(
    labels
      .map((label) => label.ariaLabel)
      .filter((value): value is string => !!value),
  );
  for (const text of texts) {
    if (!aria.has(text)) {
      throw new Error(`полный текст «${text}» не найден в aria-label`);
    }
  }
}

/** Размещённые (не `unplaced`) подписи не выходят за кадр. */
export function assertLabelsFramed(
  labels: readonly RenderedLabel[],
  frame: { minX: number; minY: number; maxX: number; maxY: number },
  epsilon = 0.01,
): void {
  for (const label of labels) {
    if (label.unplaced) continue;
    if (
      label.box.left < frame.minX - epsilon ||
      label.box.right > frame.maxX + epsilon ||
      label.box.top < frame.minY - epsilon ||
      label.box.bottom > frame.maxY + epsilon
    ) {
      throw new Error(
        `подпись «${label.ariaLabel ?? label.text}» вне кадра: ` +
          `${JSON.stringify(label.box)} vs ${JSON.stringify(frame)}`,
      );
    }
  }
}
