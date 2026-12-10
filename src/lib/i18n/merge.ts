/**
 * Слить слои словаря. Дубликат ключа между слоями — ошибка разработчика:
 * падаем на старте (и в тестах), а не молча затираем строку.
 */
export function mergeDictionaries(
  layers: readonly Readonly<Record<string, string>>[],
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const layer of layers) {
    for (const [key, value] of Object.entries(layer)) {
      if (key in result) {
        throw new Error(`Дублирующийся i18n-ключ между слоями: ${key}`);
      }
      result[key] = value;
    }
  }
  return result;
}
