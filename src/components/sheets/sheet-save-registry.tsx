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
} from '@/lib/storage/client';

/**
 * ─── LANDMARK: SHEET SAVE REGISTRY ─────────────────────────────────────────
 * Один `saveAll` листа без `ref`-машинки секций. Секция регистрирует свой
 * колбэк сохранения (через `useSectionDraft`), лист вызывает `registry.saveAll()`
 * из `SheetHandle.saveAll`. Порядок — порядок регистрации; `false` из колбэка
 * останавливает обход (секция сообщает о конфликте/ошибке).
 *
 * Провайдер живёт в хосте (`CharacterSheet`), поэтому все редакции получают
 * один реестр, а старые листы с `useImperativeHandle` продолжают работать.
 */
const SheetSaveRegistryContext = createContext<SheetSaveRegistry | null>(null);

export function SheetSaveRegistryProvider({
  children,
}: {
  children: ReactNode;
}) {
  const value = useMemo(() => createSaveRegistry(), []);

  return (
    <SheetSaveRegistryContext.Provider value={value}>
      {children}
    </SheetSaveRegistryContext.Provider>
  );
}

export function useSheetSaveRegistry(): SheetSaveRegistry {
  const registry = useContext(SheetSaveRegistryContext);
  if (!registry) {
    throw new Error('useSheetSaveRegistry требует провайдера листа.');
  }
  return registry;
}

/**
 * Зарегистрировать собственный колбэк сохранения в `saveAll` листа, пока он
 * активен (обычно — пока открыт редактор секции). Для секций, которые сами
 * ведут черновик сложной формы и не переходят на `useSectionDraft`.
 */
export function useSheetSave(
  active: boolean,
  save: () => boolean | void,
): void {
  const registry = useSheetSaveRegistry();
  const registerKey = useId();
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    if (!active) return;
    return registry.register(registerKey, () => saveRef.current());
  }, [active, registerKey, registry]);
}
