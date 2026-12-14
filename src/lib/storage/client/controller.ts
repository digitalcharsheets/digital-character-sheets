import { formatIfMatch, readRevisionField } from '../shared';
import { createSaveQueue } from './queue';

/**
 * ─── LANDMARK: SAVE CONTROLLER ──────────────────────────────────────────────
 * Один движок клиентского сохранения с тремя политиками:
 *
 *   • `queue`    — листы: одно сохранение за раз, коалесинг правок, повторы
 *                  сети/5xx, черновик и страница+seq (`createSaveQueue`
 *                  остаётся внутренним движком политики);
 *   • `autosave` — сцены: ручное сохранение + страховочный таймер + досылка
 *                  при уходе со страницы, один PATCH, `409` — решение человека;
 *   • `manual`   — документы и журнал стола: только явное сохранение с
 *                  `If-Match`, без таймеров.
 *
 * Адаптер отвечает только за транспорт и разбор ответа; статус, версия,
 * «есть несохранённое» и таймеры — здесь. Модуль чистый: без React и без fs,
 * поэтому его использует и браузер, и unit-тесты.
 */

export type SaveStatus =
  'clean' | 'dirty' | 'saving' | 'saved' | 'error' | 'conflict';

export type SavePolicy = 'queue' | 'autosave' | 'manual';

export interface SaveResult {
  /** HTTP-статус ответа; `null` — сеть недоступна или ответ не разобран. */
  status: number | null;
  /** Новая версия записи из ответа сервера. */
  rev?: number;
  /** `409 rev_mismatch`: серверная версия ушла вперёд. */
  conflict?: boolean;
  /** Сохранённая запись, если адаптер её получил (для `applySaved`). */
  data?: unknown;
}

export interface SaveRequest<T> {
  id: string;
  /** Снимок черновика на момент отправки. */
  data: T;
  /** Отправляемая часть (у очереди — склеенный батч, у остальных — весь снимок). */
  patch: Partial<T>;
  /** Заголовок `If-Match`; `*` — версия ещё неизвестна. */
  ifMatch: string;
  keepalive?: boolean;
  meta?: { page: string; seq: number };
}

export interface SaveAdapter<T> {
  save(request: SaveRequest<T>): Promise<SaveResult>;
}

export interface SaveControllerOptions<T> {
  id: string;
  policy: SavePolicy;
  adapter: SaveAdapter<T>;
  /** Начальная версия и черновик (серверный снимок примонтированного экрана). */
  initial?: T | null;
  /** Версия без черновика: ручному сохранению документа нужен только `rev`. */
  initialRev?: number;
  /** Поле версии записи; по умолчанию `rev`. */
  revField?: string;
  /** Период страховочного автосейва, мс (только `autosave`). */
  autosaveMs?: number;
  settleMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
  /** Можно ли сейчас писать (read-only экран — `false`). */
  canSave?: () => boolean;
  /**
   * Как применить успешный ответ к черновику. Нужна, когда правки пришли во
   * время запроса: свежие поля обязаны остаться, а версия — обновиться.
   */
  applySaved?: (
    current: T | undefined,
    sent: T,
    result: SaveResult,
  ) => T | undefined;
  onStatus?: (status: SaveStatus) => void;
  onSaved?: (result: SaveResult) => void;
  onError?: (result: SaveResult) => void;
  onConflict?: (result: SaveResult) => void;
  /** Инъекция таймеров для тестов. */
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
}

export interface SaveController<T> {
  readonly id: string;
  readonly status: SaveStatus;
  readonly dirty: boolean;
  /** Текущий черновик (для сохранения в sessionStorage и т.п.). */
  getData(): T | undefined;
  markDirty(patch: Partial<T>): void;
  saveNow(options?: { keepalive?: boolean }): Promise<boolean>;
  /**
   * Сохранить поверх серверной версии: `rev` — версия из ответа 409 (сцена),
   * без аргумента — «как есть» (документ после подтверждения).
   */
  forceSave(rev?: number): Promise<boolean>;
  reset(server: T | null): void;
  destroy(): void;
}

const isSuccess = (status: number | null): boolean =>
  status !== null && status >= 200 && status < 300;

const DEFAULT_AUTOSAVE_MS = 60_000;

/**
 * Явное сохранение документа одной операцией: создать контроллер политики
 * `manual`, отметить патч и дождаться ответа. Нужна экранам с формой
 * «сохранить/отмена», чтобы не повторять обвязку контроллера в каждом.
 */
export async function saveManually<T extends object>(options: {
  id: string;
  payload: Partial<T>;
  /** Известная версия записи; у создания её нет. */
  rev?: number;
  adapter: SaveAdapter<T>;
}): Promise<boolean> {
  const controller = createSaveController<T>({
    id: options.id,
    policy: 'manual',
    initialRev: options.rev,
    adapter: options.adapter,
  });
  controller.markDirty(options.payload);
  const saved = await controller.saveNow();
  controller.destroy();
  return saved;
}

export function createSaveController<T extends object>(
  options: SaveControllerOptions<T>,
): SaveController<T> {
  const {
    id,
    policy,
    adapter,
    revField = 'rev',
    autosaveMs = DEFAULT_AUTOSAVE_MS,
    settleMs = 250,
    maxAttempts = 3,
    retryDelayMs = 5000,
    applySaved,
    onSaved,
    onError,
    onConflict,
    onStatus,
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
  } = options;

  let draft: T | undefined = options.initial ?? undefined;
  let rev: number | undefined =
    draft === undefined
      ? options.initialRev
      : readRevisionField(draft, revField);
  let status: SaveStatus = 'clean';
  let dirty = false;
  let inFlight = false;
  let pending = false;
  let destroyed = false;
  /** Растёт на каждой правке: по нему видно, менялся ли черновик в полёте. */
  let version = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const pageId = `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  let seq = 0;
  let lastOk = true;
  let lastResult: SaveResult = { status: null };

  const setStatus = (next: SaveStatus): void => {
    if (status === next) return;
    status = next;
    onStatus?.(next);
  };

  /** Очередь политики `queue`: движок живёт в `queue.ts`, здесь только обёртка. */
  const queue =
    policy === 'queue'
      ? createSaveQueue<T>({
          send: async (id_, patch, meta) => {
            const result = await adapter.save({
              id: id_,
              data: (draft ?? ({} as T)) as T,
              patch,
              ifMatch: formatIfMatch(rev),
              meta,
            });
            lastResult = result;
            lastOk = isSuccess(result.status) && !result.conflict;
            if (typeof result.rev === 'number') rev = result.rev;
            return result.conflict ? 409 : result.status;
          },
          onError: () => {
            lastOk = false;
            if (lastResult.conflict) {
              setStatus('conflict');
              onConflict?.(lastResult);
            } else {
              setStatus('error');
              onError?.(lastResult);
            }
          },
          onSaved: () => {
            setStatus('saved');
            onSaved?.(lastResult);
          },
          onChange: (hasPending) => {
            if (hasPending) setStatus('dirty');
            else if (status === 'saved') setStatus('clean');
          },
          settleMs,
          maxAttempts,
          retryDelayMs,
          setTimeoutFn,
          clearTimeoutFn,
        })
      : null;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeoutFn(timer);
      timer = null;
    }
  };

  /** Страховочный автосейв: только `autosave`, только из состояния `dirty`. */
  const scheduleAutosave = (): void => {
    if (policy !== 'autosave' || timer !== null) return;
    timer = setTimeoutFn(() => {
      timer = null;
      void performSave(undefined, true);
    }, autosaveMs);
  };

  async function performSave(
    revOverride?: number,
    keepalive = false,
  ): Promise<boolean> {
    if (destroyed) return false;
    if (options.canSave && !options.canSave()) return true;
    const sent = draft;
    if (sent === undefined) return true;
    if (inFlight) {
      pending = true;
      return false;
    }

    inFlight = true;
    pending = false;
    clearTimer();
    setStatus('saving');
    const versionAtStart = version;
    const ifMatch = formatIfMatch(revOverride ?? rev);
    let conflictHit = false;

    try {
      const result = await adapter.save({
        id,
        data: sent,
        patch: sent,
        ifMatch,
        ...(keepalive ? { keepalive: true } : {}),
      });
      if (result.conflict) {
        conflictHit = true;
        pending = false;
        setStatus('conflict');
        onConflict?.(result);
        return false;
      }
      if (!isSuccess(result.status)) {
        setStatus('error');
        onError?.(result);
        return false;
      }
      if (typeof result.rev === 'number') rev = result.rev;
      const current = draft;
      draft = applySaved
        ? applySaved(current, sent, result)
        : current !== undefined && result.rev !== undefined
          ? ({ ...current, [revField]: result.rev } as T)
          : current;
      onSaved?.(result);
      if (version !== versionAtStart) {
        // Пока шёл запрос, экран продолжил править: сразу ещё один заход.
        pending = true;
        setStatus('dirty');
      } else {
        dirty = false;
        setStatus('saved');
      }
      return true;
    } catch {
      if (!conflictHit) {
        setStatus('error');
        onError?.({ status: null });
      }
      return false;
    } finally {
      inFlight = false;
      if (!conflictHit && pending) {
        pending = false;
        void performSave(undefined, false);
      }
    }
  }

  return {
    get id() {
      return id;
    },
    get status() {
      return status;
    },
    get dirty() {
      return dirty;
    },
    getData: () => draft,
    markDirty(patch: Partial<T>): void {
      if (destroyed) return;
      draft = { ...(draft ?? ({} as T)), ...patch } as T;
      version += 1;
      dirty = true;
      if (queue) {
        seq += 1;
        queue.enqueue(id, patch, { page: pageId, seq });
        return;
      }
      setStatus('dirty');
      if (policy === 'autosave') scheduleAutosave();
    },
    async saveNow(saveOptions?: { keepalive?: boolean }): Promise<boolean> {
      if (queue) {
        await queue.idle();
        return lastOk;
      }
      return performSave(undefined, saveOptions?.keepalive ?? false);
    },
    async forceSave(overrideRev?: number): Promise<boolean> {
      if (queue) {
        // У очереди нет понятия принудительной версии: адаптер сам решает,
        // каким `If-Match` отправить накопленное.
        queue.retryAll();
        await queue.idle();
        return lastOk;
      }
      return performSave(overrideRev);
    },
    reset(server: T | null): void {
      clearTimer();
      draft = server ?? undefined;
      rev = server ? readRevisionField(server, revField) : undefined;
      version = 0;
      pending = false;
      dirty = false;
      setStatus('clean');
    },
    destroy(): void {
      destroyed = true;
      clearTimer();
    },
  };
}
