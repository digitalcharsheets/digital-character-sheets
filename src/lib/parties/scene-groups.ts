/**
 * Группировка сцен по папкам с сохранением порядка: один порядок для списка
 * редактора и витрины, иначе перетаскивание в списке и галерея разъезжаются.
 */
export function groupScenesByFolder<T extends { folder?: string }>(
  scenes: readonly T[],
): Array<{ folder: string | undefined; scenes: T[] }> {
  return scenes.reduce<Array<{ folder: string | undefined; scenes: T[] }>>(
    (result, scene) => {
      const folder = scene.folder?.trim() || undefined;
      const group = result.find((item) => item.folder === folder);
      if (group) group.scenes.push(scene);
      else result.push({ folder, scenes: [scene] });
      return result;
    },
    [],
  );
}
