'use client';

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';

import {
  createSaveRegistry,
  type SheetSaveRegistry,
  type SheetSaveRegistryStore,
} from '@/lib/storage/client';

export type { SheetSaveEntry, SheetSaveRegistry } from '@/lib/storage/client';

/**
 * ─── LANDMARK: SHEET SAVE REGISTRY ─────────────────────────────────────────
 * Один `saveAll` листа без `ref`-машинки секций. Секция регистрирует свой
 * черновик (`useSectionDraft`) или агрегатный колбэк (`useSectionSave`), а
 * лист вызывает `registry.saveAll()` из `SheetHandle.saveAll`.
 *
 * Провайдер живёт на уровне хоста (шапка, страница и лист — под ним), поэтому
 * тумблер правки видит `hasDirty()` и может провести диалог «Сохранить /
 * Не сохранять / Остаться». `focusout` на документе досылает dirty-черновики
 * при уходе из поля, включая поля в порталах (поповеры, шторки).
 */
const SheetSaveRegistryContext = createContext<SheetSaveRegistryStore | null>(
  null,
);

export function SheetSaveRegistryProvider({
  children,
  onDirtyChange,
}: {
  children: ReactNode;
  /** Сообщить хосту, что появился/исчез неотправленный черновик. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const value = useMemo(() => createSaveRegistry(), []);

  /*
    Dirty-флаг сообщаем хосту синхронно из подписки реестра, без
    `useSyncExternalStore`: иначе первое изменение черновика давало лишний
    коммит провайдера, а затем ещё и коммит хоста из эффекта. Гостю
    автосохранения не нужны, но тот же провайдер обслуживает гостевой лист.
  */
  useEffect(() => {
    let last = value.hasDirty();
    onDirtyChange?.(last);
    return value.subscribe(() => {
      const next = value.hasDirty();
      if (next === last) return;
      last = next;
      onDirtyChange?.(next);
    });
  }, [value, onDirtyChange]);

  useEffect(() => {
    const handleFocusOut = () => {
      // Пока открыт диалог ухода, уход фокуса на его кнопку не должен
      // молча сохранять черновик до решения «Сохранить / Не сохранять».
      if (value.isAutoSaveSuspended()) return;
      value.flushDirty();
    };
    document.addEventListener('focusout', handleFocusOut);
    return () => document.removeEventListener('focusout', handleFocusOut);
  }, [value]);

  return (
    <SheetSaveRegistryContext.Provider value={value}>
      {children}
    </SheetSaveRegistryContext.Provider>
  );
}

/** Внутренний доступ к подписке/сбросу dirty для хуков SDK и хоста. */
export function useSheetSaveRegistryStore(): SheetSaveRegistryStore {
  const registry = useContext(SheetSaveRegistryContext);
  if (!registry) {
    throw new Error('useSheetSaveRegistry требует провайдера листа.');
  }
  return registry;
}

/** Публичный доступ плагина: `{ register, saveAll, discardAll, hasDirty }`. */
export function useSheetSaveRegistry(): SheetSaveRegistry {
  return useSheetSaveRegistryStore();
}

/**
 * Зарегистрировать собственный агрегатный колбэк в `saveAll` листа. Для
 * секций, которые собирают один патч из нескольких черновиков: колбэк
 * вызывается хостом при `saveAll` (выход из правки, переход, История/Поделиться).
 */
export function useSectionSave(
  active: boolean,
  save: () => boolean | void,
): void {
  const registry = useSheetSaveRegistryStore();
  const registerKey = useId();
  const saveRef = useRef(save);

  useEffect(() => {
    saveRef.current = save;
  });

  useEffect(() => {
    if (!active) return;
    return registry.register(registerKey, { save: () => saveRef.current() });
  }, [active, registerKey, registry]);
}
