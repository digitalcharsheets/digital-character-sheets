/**
 * ─── LANDMARK: STRUCTURED LOG ───────────────────────────────────────────────
 * Одна строка — один JSON-объект. Так journalctl/агрегатор может фильтровать
 * по `level`, `event`, `requestId`, а оператор — не читать склеенный текст.
 *
 * Сюда не попадают request body, cookie, email и значения секретов: ключи с
 * такими именами редактируются. Ошибки передаются через `errorDetails()`,
 * чтобы стек не разрастался в каждой строке.
 *
 * Модуль не импортирует Node API: его импортирует proxy (Edge), где доступен
 * только console. `writeHuman()` при наличии `process.stdout` пишет напрямую
 * туда, иначе откатывается на console. Это единственный не-JSON вывод —
 * человекочитаемый баннер учётных данных первого администратора, который
 * нельзя пропускать через редакцию полей.
 */

export type LogSeverity = 'info' | 'warn' | 'error';

export type LogFields = Record<string, unknown>;

const SENSITIVE_KEY = /(password|secret|token|authorization|cookie|email)/i;
const REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,128}$/;
const CIRCULAR = '[circular]';
const UNSERIALIZABLE = '[unserializable]';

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

/**
 * Привести значение к JSON-безопасному виду. `ancestors` — только текущая
 * ветка: общий объект в двух полях сериализуется дважды, а настоящий цикл
 * превращается в `[circular]`; функция/символ/BigInt/Date не роняют запись.
 * Исключение геттера или Proxy ловится на уровне поля.
 */
function serializeValue(value: unknown, ancestors: Set<object>): unknown {
  if (value instanceof Error) return errorDetails(value);
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  }
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function') {
    return `[function ${value.name || 'anonymous'}]`;
  }
  if (typeof value === 'symbol') return value.toString();
  if (Array.isArray(value)) {
    if (ancestors.has(value)) return CIRCULAR;
    ancestors.add(value);
    try {
      return value.map((item) => serializeValue(item, ancestors));
    } finally {
      ancestors.delete(value);
    }
  }
  if (value !== null && typeof value === 'object') {
    if (ancestors.has(value)) return CIRCULAR;
    ancestors.add(value);
    // Null-prototype контейнер: ключ `__proto__` из данных остаётся обычным
    // полем и не меняет прототип результата.
    const result: LogFields = Object.create(null) as LogFields;
    try {
      for (const key of Object.keys(value)) {
        if (SENSITIVE_KEY.test(key)) {
          result[key] = '[redacted]';
          continue;
        }
        try {
          result[key] = serializeValue((value as LogFields)[key], ancestors);
        } catch {
          result[key] = UNSERIALIZABLE;
        }
      }
    } finally {
      ancestors.delete(value);
    }
    return result;
  }
  return value;
}

function redact(fields: LogFields): LogFields {
  const result: LogFields = Object.create(null) as LogFields;
  const ancestors = new Set<object>();
  for (const key of Object.keys(fields)) {
    if (SENSITIVE_KEY.test(key)) {
      result[key] = '[redacted]';
      continue;
    }
    try {
      result[key] = serializeValue(fields[key], ancestors);
    } catch {
      result[key] = UNSERIALIZABLE;
    }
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

function writeLine(severity: LogSeverity, line: string): void {
  if (severity === 'error') console.error(line);
  else if (severity === 'warn') console.warn(line);
  else console.log(line);
}

/** Записать структурированную строку в stdout/stderr. */
export function logEvent(
  severity: LogSeverity,
  event: string,
  fields: LogFields = {},
): void {
  const ts = new Date().toISOString();
  let line: string;
  try {
    const safeFields = redact(fields);
    // Метаданные строки не переопределяются полями события: иначе
    // `severity`/`event`/`ts` из данных сломали бы фильтрацию журнала.
    delete safeFields.ts;
    delete safeFields.severity;
    delete safeFields.event;
    const entry = { ts, severity, event, ...safeFields };
    const serialized = JSON.stringify(entry);
    line =
      typeof serialized === 'string'
        ? serialized
        : JSON.stringify({
            ts,
            severity,
            event,
            serializationError: UNSERIALIZABLE,
          });
  } catch {
    // Логирование не должно ронять запрос или процесс из-за экзотических
    // данных (Proxy, toJSON, BigInt): пишем минимальную валидную строку.
    line = JSON.stringify({
      ts,
      severity,
      event,
      serializationError: UNSERIALIZABLE,
    });
  }
  writeLine(severity, line);
}

/** Структурированная запись информационного события. */
export function logInfo(event: string, fields: LogFields = {}): void {
  logEvent('info', event, fields);
}

/** Структурированная запись предупреждения. */
export function logWarn(event: string, fields: LogFields = {}): void {
  logEvent('warn', event, fields);
}

/** Структурированная запись ошибки. */
export function logError(event: string, fields: LogFields = {}): void {
  logEvent('error', event, fields);
}

/**
 * Записать ошибку события: `error` сериализуется как `{ name, message, code? }`
 * и не может быть перекрыт полями. Для catch-блоков: причина отказа и
 * идентификаторы (uid, characterId, …) остаются отдельными полями.
 */
export function logFailure(
  event: string,
  error: unknown,
  fields: LogFields = {},
): void {
  logEvent('error', event, { ...fields, error });
}

/**
 * Мост для мест, где раньше был `console.*`: строка становится `message`,
 * Error — полем `error`, остальные значения — `details`. Событие всё равно
 * именованное, поэтому журнал фильтруется по `event`, а редакция и
 * сериализация те же, что у `logEvent`.
 */
export function logConsole(
  severity: LogSeverity,
  event: string,
  ...args: unknown[]
): void {
  const fields: LogFields = {};
  if (args.length > 0) {
    const [first, ...rest] = args;
    if (typeof first === 'string') {
      fields.message = first;
    } else {
      rest.unshift(first);
    }
    const errors = rest.filter((item): item is Error => item instanceof Error);
    const others = rest.filter((item) => !(item instanceof Error));
    if (errors.length === 1) fields.error = errors[0];
    else if (errors.length > 1) fields.errors = errors;
    if (others.length > 0) fields.details = others;
  }
  logEvent(severity, event, fields);
}

/**
 * Единственный не-JSON вывод приложения: человекочитаемый баннер учётных
 * данных первого администратора. Пароль нельзя класть в JSON: он попал бы в
 * journald/агрегатор как поле и мог быть отредактирован. Пишем напрямую в
 * stdout (в браузере/Edge без `process.stdout` — в console), поэтому баннер
 * не проходит через `logEvent`. Остальные сообщения — только JSON.
 */
export function writeHuman(text: string): void {
  const line = text.endsWith('\n') ? text : `${text}\n`;
  const stdout = (
    globalThis as {
      process?: { stdout?: { write?: (chunk: string) => unknown } };
    }
  ).process?.stdout;
  if (stdout && typeof stdout.write === 'function') {
    stdout.write(line);
    return;
  }
  console.log(line.slice(0, -1));
}
