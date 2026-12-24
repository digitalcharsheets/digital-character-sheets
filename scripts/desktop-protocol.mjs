/**
 * ─── LANDMARK: DESKTOP PROTOCOL ─────────────────────────────────────────────
 * NDJSON-контракт между `dcs-tray.exe` и скрытым агентом
 * (`launcher.mjs --desktop-agent`). Один плоский JSON-объект на строку,
 * транспорт — унаследованные stdin/stdout дочернего процесса. Точные поля и
 * коды ошибок описаны в `scripts/wintray/PROTOCOL.md`; этот модуль —
 * единственная точка разбора/сборки кадров на Node-стороне.
 *
 * Почему плоский объект: C++-сторона несёт маленький парсер без сторонних
 * библиотек, поэтому вложенные объекты/массивы в командах запрещены, а
 * значения — только скаляры. Ошибка разбора не роняет агент: вызывающий
 * получает `ProtocolError` с кодом и id (если его удалось прочитать).
 */
export const PROTOCOL_VERSION = 1;

/** Ошибка разбора/валидации кадра протокола. */
export class ProtocolError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number | string | null} [id]
   */
  constructor(code, message, id = null) {
    super(message);
    this.name = 'ProtocolError';
    this.code = code;
    this.id = id;
  }
}

/** Плоское ли значение: скаляр, который умеет нести JSON-команда. */
function isFlatScalar(value) {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}

/** Валидный id команды: целое число или непустая строка. */
function isValidId(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * Разобрать строку команды. Пустая строка возвращает null (её пропускают).
 * @param {string} line
 * @returns {{ id: number | string, cmd: string, [key: string]: unknown } | null}
 */
export function parseCommandLine(line) {
  const text = typeof line === 'string' ? line.trim() : '';
  if (text === '') return null;

  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProtocolError('bad_json', 'строка не является JSON-объектом');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ProtocolError('bad_json', 'ожидался JSON-объект');
  }
  const id = isValidId(raw.id) ? raw.id : null;
  if (raw.protocol !== undefined && raw.protocol !== PROTOCOL_VERSION) {
    throw new ProtocolError(
      'protocol_unsupported',
      `поддерживается protocol ${PROTOCOL_VERSION}, получено ${String(raw.protocol)}`,
      id,
    );
  }
  if (!isValidId(raw.id)) {
    throw new ProtocolError('bad_request', 'команда без корректного id', null);
  }
  if (typeof raw.cmd !== 'string' || raw.cmd.trim() === '') {
    throw new ProtocolError('bad_request', 'команда без cmd', id);
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'protocol' || key === 'id' || key === 'cmd') continue;
    if (!isFlatScalar(value)) {
      throw new ProtocolError(
        'bad_request',
        `поле ${key} должно быть плоским значением (строка/число/boolean/null)`,
        id,
      );
    }
  }
  return { ...raw, id, cmd: raw.cmd.trim() };
}

/** Собрать исходящее сообщение: protocol всегда первый и равен 1. */
export function formatMessage(fields) {
  return `${JSON.stringify({ protocol: PROTOCOL_VERSION, ...fields })}\n`;
}

/** Событие без id (`hello`, `state`, `operation`, ...). */
export function formatEvent(event, fields = {}) {
  return formatMessage({ event, ...fields });
}

/** Успешный ответ на команду. */
export function formatSuccess(id, fields = {}) {
  return formatMessage({ id, ok: true, ...fields });
}

/** Ответ-ошибка на команду; ошибка всегда `{code, message}`. */
export function formatError(id, code, message, extra = {}) {
  return formatMessage({
    id,
    ok: false,
    error: { code, message, ...extra },
  });
}

/**
 * Прочитать NDJSON-поток: буферизует неполные строки и вызывает `onLine` по
 * одной завершённой строке. Возвращает функцию `flush()` для остатка при
 * закрытии потока.
 * @param {(line: string) => void} onLine
 */
export function createLineSplitter(onLine) {
  let buffer = '';
  return {
    push(chunk) {
      buffer += chunk;
      let index = buffer.indexOf('\n');
      while (index !== -1) {
        const line = buffer.slice(0, index).replace(/\r$/, '');
        buffer = buffer.slice(index + 1);
        if (line.trim() !== '') onLine(line);
        index = buffer.indexOf('\n');
      }
    },
    flush() {
      const rest = buffer.trim();
      buffer = '';
      if (rest !== '') onLine(rest);
    },
  };
}
