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
  ].map(([x, y]) => ({
    x: (x - y) * COS30,
    y: (x + y) * SIN30,
  }));
  const minX = Math.min(...projected.map((point) => point.x)) - margin;
  const maxX = Math.max(...projected.map((point) => point.x)) + margin;
  const minY = Math.min(...projected.map((point) => point.y)) - margin;
  const maxY = Math.max(...projected.map((point) => point.y)) + margin;
  return `${round(minX)} ${round(minY)} ${round(maxX - minX)} ${round(maxY - minY)}`;
}
