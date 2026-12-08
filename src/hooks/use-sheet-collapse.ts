'use client';

import { useCallback, useSyncExternalStore } from 'react';

/**
 * ─── LANDMARK: SHEET_COLLAPSE_PREFERENCE ──────────────────────────────────
 * Свёрнутость блоков листа живёт в localStorage, как «компактный вид» и
 * масштаб интерфейса: это раскладка устройства, а не данные персонажа. В JSON
 * листа её не пишем, иначе состояние попало бы в экспорт и разъехалось бы
 * между устройствами; схема остаётся прежней.
 *
 * Ключ один на блок (`sheet-collapse:v1:<block-id>`), а не на лист: блок с
 * тем же смыслом («Навыки», «Снаряжение») должен быть в одном состоянии на
 * всех персонажах и обеих редакциях. Версия в ключе оставлена на случай,
 * если формат значения придётся сменить без чтения старых данных.
 *
 * Первый кадр — всегда раскрыт (`getServerSnapshot`): сервер не знает
 * storage, а синхронное чтение в рендере дало бы hydration-ошибку. Значение
 * приходит сразу после монтирования, тем же приёмом, что у
 * `useSheetViewPreference`.
 */
const STORAGE_PREFIX = 'sheet-collapse:v1:';

function sheetCollapseStorageKey(blockId: string): string {
  return `${STORAGE_PREFIX}${blockId}`;
}

/** Значение ключа: `'1'` раскрыт, `'0'` свёрнут, всё остальное — не задано. */
function parseSheetCollapse(raw: string | null): boolean | undefined {
  if (raw === '1') return true;
  if (raw === '0') return false;
  return undefined;
}

interface CollapseEntry {
  /** `undefined` — в storage ничего нет, действует умолчание блока. */
  value: boolean | undefined;
  /** Первое чтение storage уже случилось: повторно не читаем. */
  hydrated: boolean;
  listeners: Set<() => void>;
}

const entries = new Map<string, CollapseEntry>();
let storageBound = false;

function entry(key: string): CollapseEntry {
  let found = entries.get(key);
  if (!found) {
    found = { value: undefined, hydrated: false, listeners: new Set() };
    entries.set(key, found);
  }
  return found;
}

function readStored(key: string): boolean | undefined {
  try {
    return parseSheetCollapse(localStorage.getItem(key));
  } catch {
    // Приватный режим или запрет storage: блок живёт по умолчанию.
    return undefined;
  }
}

function emit(key: string, value: boolean | undefined) {
  const found = entry(key);
  if (found.value === value && found.hydrated) return;
  found.value = value;
  found.hydrated = true;
  found.listeners.forEach((listener) => listener());
}

function onStorage(event: StorageEvent) {
  // `clear()` приходит без ключа: блоки возвращаются к своим умолчаниям.
  if (event.key === null) {
    entries.forEach((_, key) => emit(key, readStored(key)));
    return;
  }
  if (!event.key.startsWith(STORAGE_PREFIX)) return;
  // Обновляем только уже смонтированные блоки: остальные прочитают ключ сами.
  if (!entries.has(event.key)) return;
  emit(event.key, parseSheetCollapse(event.newValue));
}

function hydrate(key: string) {
  const found = entry(key);
  if (found.hydrated) return;
  found.hydrated = true;
  if (!storageBound && typeof window !== 'undefined') {
    storageBound = true;
    window.addEventListener('storage', onStorage);
  }
  found.value = readStored(key);
}

function subscribeKey(key: string, listener: () => void) {
  const found = entry(key);
  found.listeners.add(listener);
  hydrate(key);
  return () => {
    found.listeners.delete(listener);
  };
}

function setKey(key: string, next: boolean) {
  try {
    localStorage.setItem(key, next ? '1' : '0');
  } catch {
    /* storage недоступен - выбор останется в памяти до перезагрузки */
  }
  emit(key, next);
}

/**
 * Состояние раскрытия блока листа с запоминанием в localStorage.
 *
 * `blockId` — стабильный идентификатор смысла блока (`skills-section`,
 * `info-conditions`), а не локализованный заголовок: язык интерфейса не
 * должен терять настройку. `defaultOpen` — вид блока, пока игрок его не
 * трогал.
 */
export function useSheetCollapse(blockId: string, defaultOpen = true) {
  const key = sheetCollapseStorageKey(blockId);
  const subscribe = useCallback(
    (listener: () => void) => subscribeKey(key, listener),
    [key],
  );
  const getSnapshot = useCallback(() => entry(key).value, [key]);
  const getServerSnapshot = useCallback(() => undefined, []);
  const stored = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const setOpen = useCallback((next: boolean) => setKey(key, next), [key]);

  return [stored ?? defaultOpen, setOpen] as const;
}
