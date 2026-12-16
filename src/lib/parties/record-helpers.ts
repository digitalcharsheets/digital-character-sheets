/**
 * Общие примитивы чтения записей стола и раскладки: один allowlist-подход
 * к JSON, датам и строкам, чтобы `record.ts` и `layout.ts` не расходились.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function trimmedText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return value.trim();
}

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
