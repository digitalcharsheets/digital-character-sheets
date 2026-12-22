/**
 * ─── LANDMARK: SKEW PROJECTION ────────────────────────────────────────────
 * Третье представление ТВ: вся плоская карта (`SceneSvg`) наклоняется одной
 * матрицей 30°, без экструзии стен и без стендиков — «скос». Это дешёвый
 * промежуточный вид между плоской картой и диорамой; текст, круги и кольца
 * наклоняются вместе с полом, как в пробе макета (DIORAMA §5.0, вариант B).
 */
const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;

/** `matrix(a b c d e f)`: x' = (x−y)·cos30, y' = (x+y)·sin30. */
export const SKEW_MATRIX = `matrix(${Math.round(COS30 * 1000) / 1000} ${SIN30} ${Math.round(-COS30 * 1000) / 1000} ${SIN30} 0 0)`;

/**
 * Точка плоской карты в системе скоса: `((x−y)·cos30, (x+y)·sin30)`.
 * Одна формула на матрицу, кадр и content-bounds, чтобы проекция кадра не
 * расходилась с тем, что реально рисует `SKEW_MATRIX`.
 */
export function skewProjectPoint(
  x: number,
  y: number,
): { x: number; y: number } {
  return { x: (x - y) * COS30, y: (x + y) * SIN30 };
}

/**
 * Компенсация кегля подписей в skew. Кадр скоса — изометрический AABB, он
 * заметно шире плоского кадра, поэтому тот же кегль на экране мельче. Множитель
 * возвращает подписям экранный размер плоской карты (D18: имя токена на ТВ
 * ≥ 12 px).
 *
 * `viewBox` с `preserveAspectRatio="xMidYMid meet"` вписывается в контейнер
 * аспекта `a` с масштабом `1 / max(w, a·h)`, поэтому масштаб кадра скоса
 * меньше плоского в `max(w, a·h)скос / max(w, a·h)плоский` раз — на столько же
 * нужно увеличить кегль. Без `containerAspect` (экспорт без 4:3-контейнера)
 * сравниваем по ширине: оба кадра занимают одну и ту же ширину.
 */
export function skewLabelScale(
  flat: { width: number; height: number },
  skew: { width: number; height: number },
  containerAspect: number | undefined,
): number {
  const span = (frame: { width: number; height: number }) =>
    containerAspect === undefined
      ? frame.width
      : Math.max(frame.width, containerAspect * frame.height);
  const flatSpan = span(flat);
  const skewSpan = span(skew);
  if (flatSpan <= 0 || skewSpan <= 0) return 1;
  return skewSpan / flatSpan;
}

/** `viewBox` наклонённой карты: углы плоского прямоугольника + маржа. */
export function skewViewBox(
  width: number,
  height: number,
  margin: number,
): string {
  const round = (value: number) => Math.round(value * 100) / 100;
  const projected = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ].map(([x, y]) => skewProjectPoint(x, y));
  const minX = Math.min(...projected.map((point) => point.x)) - margin;
  const maxX = Math.max(...projected.map((point) => point.x)) + margin;
  const minY = Math.min(...projected.map((point) => point.y)) - margin;
  const maxY = Math.max(...projected.map((point) => point.y)) + margin;
  return `${round(minX)} ${round(minY)} ${round(maxX - minX)} ${round(maxY - minY)}`;
}
