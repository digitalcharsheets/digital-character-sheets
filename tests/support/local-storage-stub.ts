/**
 * In-memory/падающее хранилище для тестов localStorage-модулей сцены
 * (`scene-view-storage`, `scene-user-templates` и др.): один boilerplate
 * на всех, чтобы `dedupe:check` не видел копий.
 */

export function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

export function throwingStorage() {
  const fail = (): never => {
    throw new Error('storage unavailable');
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}
