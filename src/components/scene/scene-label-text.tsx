import { Fragment, type ReactNode } from 'react';

/**
 * ─── LANDMARK: SCENE LABEL TEXT ───────────────────────────────────────────
 * Общая отрисовка текста подписей для flat и диорамы: одна строка — обычный
 * текст (разметка прежняя), несколько — `<tspan>` с явными координатами.
 * Между строками стоит пробел, чтобы `textContent` по-прежнему содержал
 * слова через пробел; `aria-label`/`<title>` с полным текстом дают
 * доступность и подсказку при переносе/усечении.
 */

function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Строки подписи. При `middle` блок центрируется на якоре `y`, при
 * `alphabetic` первая строка стоит на якоре, следующие идут вниз.
 */
export function LabelLines({
  lines,
  x,
  y,
  lineHeight,
  baseline,
}: {
  lines: readonly string[];
  x: number;
  y: number;
  lineHeight: number;
  baseline: 'middle' | 'alphabetic';
}): ReactNode {
  if (lines.length === 1) return lines[0];
  const firstY =
    baseline === 'middle' ? y - ((lines.length - 1) * lineHeight) / 2 : y;
  return lines.map((line, index) => (
    <Fragment key={index}>
      <tspan x={round2(x)} y={round2(firstY + index * lineHeight)}>
        {line}
      </tspan>
      {index < lines.length - 1 ? ' ' : null}
    </Fragment>
  ));
}

/** `<title>` с полным текстом — только когда подпись перенесена или усечена. */
export function LabelTitle({
  lines,
  truncated,
  fullText,
}: {
  lines: readonly string[];
  truncated: boolean;
  fullText: string;
}): ReactNode {
  if (lines.length <= 1 && !truncated) return null;
  return <title>{fullText}</title>;
}
