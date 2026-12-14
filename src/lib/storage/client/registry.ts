/**
 * ─── LANDMARK: SAVE REGISTRY ────────────────────────────────────────────────
 * Реестр черновиков листа без React: его использует провайдер
 * (`SheetSaveRegistryProvider`) и unit-тесты. Секции регистрируют сохранение,
 * сброс и признак «есть неотправленный черновик»; лист обходит записи в
 * порядке монтирования и останавливается, когда секция вернула `false`
 * (конфликт/ошибка).
 *
 * Порядок — порядок регистрации: эффект регистрации в `useSectionDraft` не
 * зависит от `draft`, поэтому перерисовка черновика не переставляет секции.
 */
export interface SheetSaveEntry {
  /** Сохранить черновик; `false` останавливает `saveAll`. */
  save: () => boolean | void;
  /** Вернуть черновик к серверному снимку (пустые Add, «Не сохранять»). */
  discard?: () => void;
  /** Есть ли неотправленный локальный черновик. */
  isDirty?: () => boolean;
  /**
   * Приостановить отложенное автосохранение, пока открыт диалог ухода:
   * иначе таймер или blur успели бы записать черновик до выбора «Не сохранять».
   */
  suspend?: () => void;
  /** Возобновить автосохранение после «Остаться». */
  resume?: () => void;
}

export interface SheetSaveRegistry {
  register(key: string, entry: SheetSaveEntry): () => void;
  /** Сохранить все черновики в порядке монтирования; `false` — стоп. */
  saveAll(): void;
  /** Сбросить все черновики к `source` (пустые Add и «Не сохранять»). */
  discardAll(): void;
  /** Есть ли хотя бы один неотправленный черновик. */
  hasDirty(): boolean;
}

/**
 * Внутренняя часть реестра для хоста: подписка на смену dirty нужна шапке и
 * странице, а `notify` вызывают SDK-хуки после изменения черновика.
 */
export interface SheetSaveRegistryStore extends SheetSaveRegistry {
  subscribe(listener: () => void): () => void;
  notify(): void;
  /** Отправить только dirty-черновики (focusout/blur), не трогая агрегаты. */
  flushDirty(): void;
  suspendAutoSave(): void;
  resumeAutoSave(): void;
  isAutoSaveSuspended(): boolean;
}

export function createSaveRegistry(): SheetSaveRegistryStore {
  const entries = new Map<string, SheetSaveEntry>();
  const listeners = new Set<() => void>();
  let suspended = 0;

  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  return {
    register(key, entry) {
      entries.set(key, entry);
      if (suspended > 0) entry.suspend?.();
      notify();
      return () => {
        if (entries.get(key) === entry) {
          entries.delete(key);
          // Лист ушёл (все секции размонтировались) — снимаем паузу
          // автосохранения, чтобы она не пережила открытый диалог.
          if (entries.size === 0) suspended = 0;
          notify();
        }
      };
    },
    saveAll() {
      for (const entry of [...entries.values()]) {
        if (entry.save() === false) break;
      }
      notify();
    },
    discardAll() {
      for (const entry of [...entries.values()]) entry.discard?.();
      notify();
    },
    hasDirty() {
      for (const entry of entries.values()) {
        if (entry.isDirty?.()) return true;
      }
      return false;
    },
    flushDirty() {
      for (const entry of [...entries.values()]) {
        if (!entry.isDirty?.()) continue;
        if (entry.save() === false) break;
      }
      notify();
    },
    suspendAutoSave() {
      suspended += 1;
      if (suspended === 1) {
        for (const entry of [...entries.values()]) entry.suspend?.();
      }
    },
    resumeAutoSave() {
      if (suspended === 0) return;
      suspended -= 1;
      if (suspended === 0) {
        for (const entry of [...entries.values()]) entry.resume?.();
      }
    },
    isAutoSaveSuspended() {
      return suspended > 0;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify,
  };
}
