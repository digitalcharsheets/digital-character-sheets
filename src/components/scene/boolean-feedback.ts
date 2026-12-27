import type { BooleanFailureReason } from '@/lib/scene';

/**
 * ─── LANDMARK: BOOLEAN FEEDBACK ───────────────────────────────────────────
 * Причина отказа точного CSG → ключ тоста. `invalid_operands` — «нечего
 * объединять» (те же слова, что и раньше), `degenerate`/`numeric` —
 * геометрический сбой: операция отменена целиком, сцена и выделение не
 * менялись; `limit` — результат не влез в лимиты v7 (256 сегментов/32
 * контура на `path`, бюджет 600 точек, 300 примитивов). Тексты живут в
 * словаре `scenes.*` (EN/RU), поэтому UI не собирает строки сам.
 */
type BooleanToastKey =
  | 'scenes.booleanFailed'
  | 'scenes.booleanFailedGeometry'
  | 'scenes.booleanFailedLimit'
  | 'scenes.booleanFailedLineWall';

export function booleanFailureToastKey(
  reason: BooleanFailureReason,
): BooleanToastKey {
  if (reason === 'limit') return 'scenes.booleanFailedLimit';
  if (reason === 'line_wall') return 'scenes.booleanFailedLineWall';
  if (reason === 'degenerate' || reason === 'numeric') {
    return 'scenes.booleanFailedGeometry';
  }
  return 'scenes.booleanFailed';
}
