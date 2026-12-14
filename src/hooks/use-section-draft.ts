'use client';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';

import { useSheetSaveRegistryStore } from '@/components/sheets/sheet-save-registry';

/**
 * ─── LANDMARK: SECTION DRAFT ───────────────────────────────────────────────
 * Локальный черновик секции с автосохранением. `source` — серверный снимок,
 * `syncKey` (обычно id листа) сбрасывает черновик при смене документа, а
 * `save` уходит в очередь хоста по паузе (`autoSaveMs`), при `flush()` и на
 * `focusout` (через провайдер реестра).
 *
 * `dirty` означает «черновик ещё не отдан в `save`». Сетевые ретраи и очередь
 * — забота `hasPendingSaves`/`UnsavedIndicator`: `save` вернул `false` лишь
 * тогда, когда писать нельзя (валидация/конфликт), и черновик остаётся dirty.
 *
 * `source` должен быть стабильным по ссылке (поле `character.*` или
 * `useMemo`): иначе чистый черновик будет пересоздаваться на каждом рендере.
 */
export interface SectionDraftOptions<T> {
  /** Серверный снимок секции. */
  source: T;
  /** Ключ документа (обычно id листа): его смена сбрасывает черновик. */
  syncKey: string;
  /** Сохранить черновик (обычно `updateCharacter`); `false` — остаться dirty. */
  save: (draft: T) => boolean | void;
  /** Принимать новый `source` у чистого черновика; по умолчанию `true`. */
  syncOnSource?: boolean;
  /** Пауза автосохранения, мс; `0` — только `flush`/focusout. Default 700. */
  autoSaveMs?: number;
}

export interface SectionDraft<T> {
  draft: T;
  setDraft: Dispatch<SetStateAction<T>>;
  /** Для объектных черновиков: слить часть полей в черновик. */
  setPatch: (patch: Partial<T>) => void;
  dirty: boolean;
  /** Отправить черновик сейчас; `false` — `save` не дал сохранить. */
  flush: () => boolean;
  /** Вернуть черновик к последнему `source`. */
  reset: () => void;
}

export const SECTION_DRAFT_AUTO_SAVE_MS = 700;

/** `useLayoutEffect` на сервере не выполняется и предупреждает React. */
const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function useSectionDraft<T>(
  options: SectionDraftOptions<T>,
): SectionDraft<T> {
  const {
    source,
    syncKey,
    save,
    syncOnSource = true,
    autoSaveMs = SECTION_DRAFT_AUTO_SAVE_MS,
  } = options;
  const registry = useSheetSaveRegistryStore();
  const registerKey = useId();

  const [draft, setDraftState] = useState<T>(source);
  const [dirty, setDirtyState] = useState(false);
  // Пока открыт диалог ухода, автосохранение приостановлено; после «Остаться»
  // счётчик перезапускает паузу для уже dirty-черновика.
  const [resumeTick, setResumeTick] = useState(0);

  const draftRef = useRef<T>(source);
  const dirtyRef = useRef(false);
  const latestSourceRef = useRef<T>(source);
  const adoptedSourceRef = useRef<T>(source);
  const lastKeyRef = useRef(syncKey);
  const saveRef = useRef(save);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    saveRef.current = save;
  });

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const writeDraft = useCallback((value: T) => {
    draftRef.current = value;
    setDraftState(value);
  }, []);

  const markDirty = useCallback(() => {
    if (!dirtyRef.current) {
      dirtyRef.current = true;
      setDirtyState(true);
    }
    registry.notify();
  }, [registry]);

  const flush = useCallback((): boolean => {
    clearTimer();
    if (!dirtyRef.current) return true;
    const result = saveRef.current(draftRef.current);
    if (result === false) return false;
    dirtyRef.current = false;
    setDirtyState(false);
    registry.notify();
    return true;
  }, [clearTimer, registry]);

  const reset = useCallback(() => {
    clearTimer();
    dirtyRef.current = false;
    setDirtyState(false);
    const value = latestSourceRef.current;
    adoptedSourceRef.current = value;
    writeDraft(value);
    registry.notify();
  }, [clearTimer, registry, writeDraft]);

  const resumeAutoSave = useCallback(() => {
    if (dirtyRef.current) setResumeTick((tick) => tick + 1);
  }, []);

  const setDraft = useCallback<Dispatch<SetStateAction<T>>>(
    (next) => {
      const value =
        typeof next === 'function'
          ? (next as (prev: T) => T)(draftRef.current)
          : next;
      writeDraft(value);
      markDirty();
    },
    [markDirty, writeDraft],
  );

  const setPatch = useCallback(
    (patch: Partial<T>) => {
      writeDraft({ ...draftRef.current, ...patch } as T);
      markDirty();
    },
    [markDirty, writeDraft],
  );

  useIsomorphicLayoutEffect(() => {
    // Последний серверный снимок нужен reset(): если source обновился, пока
    // черновик был dirty, сброс вернёт именно актуальные данные.
    latestSourceRef.current = source;
    if (lastKeyRef.current !== syncKey) {
      lastKeyRef.current = syncKey;
      clearTimer();
      dirtyRef.current = false;
      setDirtyState(false);
      adoptedSourceRef.current = source;
      writeDraft(source);
      registry.notify();
      return;
    }
    if (
      syncOnSource &&
      !dirtyRef.current &&
      adoptedSourceRef.current !== source
    ) {
      adoptedSourceRef.current = source;
      writeDraft(source);
    }
  }, [syncKey, source, syncOnSource, clearTimer, registry, writeDraft]);

  useEffect(() => {
    if (!dirty || autoSaveMs <= 0 || registry.isAutoSaveSuspended()) return;
    const timer = setTimeout(() => {
      timerRef.current = null;
      flush();
    }, autoSaveMs);
    timerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (timerRef.current === timer) timerRef.current = null;
    };
  }, [dirty, draft, autoSaveMs, flush, registry, resumeTick]);

  useEffect(() => {
    return registry.register(registerKey, {
      save: () => flush(),
      discard: () => reset(),
      isDirty: () => dirtyRef.current,
      suspend: () => clearTimer(),
      resume: resumeAutoSave,
    });
  }, [registry, registerKey, flush, reset, clearTimer, resumeAutoSave]);

  useEffect(() => clearTimer, [clearTimer]);

  return { draft, setDraft, setPatch, dirty, flush, reset };
}
