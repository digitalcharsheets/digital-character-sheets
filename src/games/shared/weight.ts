/**
 * Вес в листах DH — свободная строка: «6 кг», «1,5», «0.5». Для суммы
 * переносимого груза нужно число, поэтому берём первое неотрицательное
 * число из строки; «кг» и прочий текст не мешают. Число тоже принимаем:
 * инвентарь хранит вес числом.
 */
export function parseWeightKg(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : undefined;
  }
  if (typeof value !== 'string') return undefined;
  const match = value.replace(',', '.').match(/\d+(?:\.\d+)?/);
  if (!match) return undefined;
  const parsed = Number.parseFloat(match[0]);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}
