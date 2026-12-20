/**
 * ─── LANDMARK: STRUCTURED LOG ───────────────────────────────────────────────
 * Одна строка — один JSON-объект. Так journalctl/агрегатор может фильтровать
 * по `level`, `event`, `requestId`, а оператор — не читать склеенный текст.
 *
 * Сюда не попадают request body, cookie, email и значения секретов: ключи с
 * такими именами редактируются. Ошибки передаются через `errorDetails()`,
 * чтобы стек не разрастался в каждой строке.
 *
 * Модуль не использует Node API: его импортирует proxy (Edge), где доступен
 * только console.
 */

export type LogSeverity = 'info' | 'warn' | 'error';

export type LogFields = Record<string, unknown>;

const SENSITIVE_KEY = /(password|secret|token|authorization|cookie|email)/i;
const REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,128}$/;

/**
 * Путь для журнала: сегменты-секреты заменяются. `share` и `display` несут
 * bearer-токены, `join` — код приглашения: любой из них в логе равен утечке
 * доступа, поэтому редакция общая и не зависит от того, какой роут её вызвал.
 */
const SECRET_PATH_RULES: ReadonlyArray<[RegExp, string]> = [
  [/^\/share\/[^/]+(?=\/|$)/, '/share/[token]'],
  [/^\/display\/[^/]+(?=\/|$)/, '/display/[token]'],
  [/^\/api\/display\/[^/]+(?=\/|$)/, '/api/display/[token]'],
  [/^\/join\/[^/]+(?=\/|$)/, '/join/[code]'],
];

/** Путь для журнала: токены экрана и коды приглашений в журнал не попадают. */
export function safeLogPath(pathname: string): string {
  return SECRET_PATH_RULES.reduce(
    (safe, [pattern, replacement]) => safe.replace(pattern, replacement),
    pathname,
  );
}

/** Проверить форму request id: длинные и «мусорные» значения в журнал не идут. */
export function isValidRequestId(value: unknown): value is string {
  return typeof value === 'string' && REQUEST_ID_RE.test(value.trim());
}

/** Принять входящий request id только в безопасной форме, иначе создать новый. */
export function createRequestId(value?: string | null): string {
  if (isValidRequestId(value)) return value.trim();

  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  // request id не секрет; fallback нужен только среде без Web Crypto.
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function serializeValue(value: unknown, seen: WeakSet<object>): unknown {
  if (value instanceof Error) return errorDetails(value);
  if (Array.isArray(value)) {
    return value.map((item) => serializeValue(item, seen));
  }
  if (value !== null && typeof value === 'object') {
    if (seen.has(value)) return '[circular]';
    seen.add(value);
    const result: LogFields = {};
    for (const [key, nested] of Object.entries(value)) {
      result[key] = SENSITIVE_KEY.test(key)
        ? '[redacted]'
        : serializeValue(nested, seen);
    }
    return result;
  }
  return value;
}

function redact(fields: LogFields): LogFields {
  const result: LogFields = {};
  const seen = new WeakSet<object>();
  for (const [key, value] of Object.entries(fields)) {
    result[key] = SENSITIVE_KEY.test(key)
      ? '[redacted]'
      : serializeValue(value, seen);
  }
  return result;
}

/** Безопасное представление ошибки: без тела запроса и без секретов. */
function errorDetails(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) {
    return { name: 'UnknownError', message: String(error) };
  }
  const code = (error as NodeJS.ErrnoException).code;
  return {
    name: error.name,
    message: error.message,
    ...(typeof code === 'string' ? { code } : {}),
  };
}

/** Записать структурированную строку в stdout/stderr. */
export function logEvent(
  severity: LogSeverity,
  event: string,
  fields: LogFields = {},
): void {
  const entry = {
    ts: new Date().toISOString(),
    severity,
    event,
    ...redact(fields),
  };
  const line = JSON.stringify(entry);
  if (severity === 'error') console.error(line);
  else if (severity === 'warn') console.warn(line);
  else console.log(line);
}
