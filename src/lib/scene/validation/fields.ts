/**
 * Общие примитивы разбора сцены: ошибка полезной нагрузки, «объект ли это»
 * и строковое поле с trim/лимитом. Вынесены отдельно, чтобы порталы и
 * основной валидатор не зависели друг от друга циклически.
 */

/** Внутренний сигнал «поле не прошло проверку»; наружу уходит как 400. */
export class ScenePayloadError extends Error {}

export function invalid(message: string): never {
  throw new ScenePayloadError(message);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Строка с разбираемой датой; пустые и нечисловые отсекаются. */
export function isValidDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() !== '' &&
    Number.isFinite(Date.parse(value))
  );
}

export function toIso(value: string): string {
  return new Date(value).toISOString();
}

export function text(
  value: unknown,
  options: { required: boolean; max: number; label: string },
): string {
  if (value === undefined && !options.required) return '';
  if (typeof value !== 'string') invalid(`${options.label} must be a string`);
  const trimmed = value.trim();
  if (options.required && trimmed === '') {
    invalid(`${options.label} is required`);
  }
  if (trimmed.length > options.max) {
    invalid(`${options.label} is longer than ${options.max} characters`);
  }
  return trimmed;
}
