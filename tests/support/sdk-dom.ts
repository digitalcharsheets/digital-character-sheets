/**
 * ─── LANDMARK: SDK COMPONENT TEST HARNESS ──────────────────────────────────
 * Общая обвязка компонентных тестов SDK (jsdom + RTL): провайдер реестра,
 * захват его store для прямых вызовов `saveAll`/`discardAll` и минимальный
 * контекст листа для монтирования секций. Живёт в тест-ките, чтобы тесты не
 * копировали каркас провайдеров.
 *
 * Полный `CharacterProvider` тянет auth, сеть и роутер, поэтому секциям в
 * компонентных тестах отдаётся только тот срез контекста, который они читают.
 */
import { createElement, useEffect, type ReactNode } from 'react';

import {
  SheetSaveRegistryProvider,
  useSheetSaveRegistryStore,
} from '@/components/sheets/sheet-save-registry';
import type { CharacterContextType } from '@/context/characters/context';

/**
 * Дети как проп для `createElement`: типы React требуют `children` в пропсах
 * компонента, а ESLint запрещает передавать его пропом. Хелпер возвращает
 * пропсы с детьми, не нарушая ни то, ни другое.
 */
export function withChildren<P extends object>(
  props: P,
  children: ReactNode,
): P & { children: ReactNode } {
  return { ...props, children };
}

/** Тип store реестра: его возвращает внутренний хук провайдера. */
export type RegistryStore = ReturnType<typeof useSheetSaveRegistryStore>;

/** Мутируемая ссылка на store: заполняется после монтирования провайдера. */
export interface RegistryHandle {
  current: RegistryStore | null;
}

export function createRegistryHandle(): RegistryHandle {
  return { current: null };
}

/** Зонд внутри провайдера: отдаёт store тесту после коммита. */
export function RegistryCapture({
  onStore,
}: {
  onStore: (store: RegistryStore) => void;
}) {
  const store = useSheetSaveRegistryStore();
  useEffect(() => {
    onStore(store);
  }, [onStore, store]);
  return null;
}

/** Колбэк для `RegistryCapture`: складывает store в `handle.current`. */
export function captureInto(handle: RegistryHandle) {
  return (store: RegistryStore) => {
    handle.current = store;
  };
}

/** Wrapper для `renderHook`: провайдер реестра плюс необязательный зонд. */
export function registryWrapper(handle?: RegistryHandle) {
  const onStore = handle ? captureInto(handle) : undefined;
  return function RegistryWrapper({ children }: { children: ReactNode }) {
    return createElement(
      SheetSaveRegistryProvider,
      null,
      onStore ? createElement(RegistryCapture, { onStore }) : null,
      children,
    );
  };
}

type SectionContextOverrides = Partial<
  Pick<
    CharacterContextType,
    'editMode' | 'setEditMode' | 'readOnly' | 'hideNotes' | 'updateCharacter'
  >
>;

/**
 * Минимальный контекст для секции листа: только поля, которые читают
 * секции (`editMode`, `setEditMode`, `readOnly`, `hideNotes`,
 * `updateCharacter`). Остальные поля контекста в этих тестах не вызываются.
 */
export function sectionCharacterContext(
  overrides: SectionContextOverrides = {},
): CharacterContextType {
  const noop = () => undefined;
  return {
    editMode: false,
    setEditMode: noop,
    readOnly: false,
    hideNotes: false,
    updateCharacter: noop,
    ...overrides,
  } as unknown as CharacterContextType;
}
