/**
 * ─── LANDMARK: SAVE REGISTRY ────────────────────────────────────────────────
 * Реестр колбэков `saveAll` листа без React: его использует провайдер
 * (`useSheetSaveRegistry`) и unit-тест. Секции регистрируют сохранение своих
 * черновиков, лист обходит их в порядке регистрации и останавливается, когда
 * секция вернула `false` (конфликт/ошибка).
 */
export interface SheetSaveRegistry {
  register(key: string, save: () => boolean | void): () => void;
  saveAll(): void;
}

export function createSaveRegistry(): SheetSaveRegistry {
  const saves = new Map<string, () => boolean | void>();
  return {
    register(key, save) {
      saves.set(key, save);
      return () => {
        if (saves.get(key) === save) saves.delete(key);
      };
    },
    saveAll() {
      for (const save of [...saves.values()]) {
        if (save() === false) break;
      }
    },
  };
}
