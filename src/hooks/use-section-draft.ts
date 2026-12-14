'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';

import { useSheetSaveRegistry } from '@/components/sheets/sheet-save-registry';

/**
 * ─── LANDMARK: SECTION DRAFT ───────────────────────────────────────────────
 * Локальный черновик секции листа: синхронизируется с серверным снимком при
 * смене листа (или когда черновик не тронут), отдаёт `dirty` и `save`, а
 * сохранение по `saveAll` листа идёт через тот же реестр, что и кнопка секции.
 *
 * Черновик не переживает смену `syncKey` (обычно `character.id`): другой лист
 * — другой документ. Правки, сделанные до сохранения, не затёрты чужим
 * обновлением листа: `source` подхватывается только у чистого черновика.
 */
export interface SectionDraftOptions<T> {
  /** Серверный снимок секции. */
  source: T;
  /** Ключ документа (обычно id листа): его смена сбрасывает черновик. */
  syncKey: string;
  /** Сохранить черновик (обычно `updateCharacter`); `false` — стоп `saveAll`. */
  save: (draft: T) => boolean | void;
  /** Не добавлять колбэк в общий `saveAll`. */
  autoRegister?: boolean;
  /**
   * Принимать новый `source` у чистого черновика. Секции, которые раньше
   * синхронизировались только по смене листа, передают `false`: иначе чужой
   * апдейт листа мог бы переписать их открытый черновик.
   */
  syncOnSource?: boolean;
}

export interface SectionDraft<T> {
  draft: T;
  setDraft: Dispatch<SetStateAction<T>>;
  /** Для объектных черновиков: слить часть полей в черновик. */
  setPatch: (patch: Partial<T>) => void;
  dirty: boolean;
  saving: boolean;
  save: () => boolean;
  reset: () => void;
}

export function useSectionDraft<T>(
  options: SectionDraftOptions<T>,
): SectionDraft<T> {
  const {
    source,
    syncKey,
    save,
    autoRegister = true,
    syncOnSource = true,
  } = options;
  const registry = useSheetSaveRegistry();
  const registerKey = useId();

  const [draft, setDraftState] = useState<T>(source);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const dirtyRef = useRef(false);
  const lastSourceRef = useRef<T>(source);
  const lastKeyRef = useRef(syncKey);
  const saveRef = useRef(save);

  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  useEffect(() => {
    if (lastKeyRef.current !== syncKey) {
      lastKeyRef.current = syncKey;
      lastSourceRef.current = source;
      dirtyRef.current = false;
      setDirty(false);
      setDraftState(source);
      return;
    }
    if (syncOnSource && !dirtyRef.current && lastSourceRef.current !== source) {
      lastSourceRef.current = source;
      setDraftState(source);
    }
  }, [syncKey, source, syncOnSource, autoRegister]);

  const setDraft = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    dirtyRef.current = true;
    setDirty(true);
    setDraftState(next);
  }, []);

  const setPatch = useCallback((patch: Partial<T>) => {
    dirtyRef.current = true;
    setDirty(true);
    setDraftState((prev) => ({ ...prev, ...patch }) as T);
  }, []);

  const runSave = useCallback((value: T): boolean => {
    setSaving(true);
    try {
      const result = saveRef.current(value);
      if (result !== false) {
        dirtyRef.current = false;
        setDirty(false);
      }
      return result !== false;
    } finally {
      setSaving(false);
    }
  }, []);

  const saveDraft = useCallback(() => runSave(draft), [draft, runSave]);

  const reset = useCallback(() => {
    dirtyRef.current = false;
    setDirty(false);
    setDraftState(lastSourceRef.current);
  }, []);

  useEffect(() => {
    if (!autoRegister) return;
    return registry.register(registerKey, () => runSave(draft));
  }, [autoRegister, draft, registerKey, registry, runSave]);

  return { draft, setDraft, setPatch, dirty, saving, save: saveDraft, reset };
}
