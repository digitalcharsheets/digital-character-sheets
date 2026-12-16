import { tablePath } from '@/lib/routes';

/**
 * Адреса экрана ведения. Собраны в одном месте, потому что на них ссылаются
 * шапка стола, сам run-экран и визуальные сценарии; ручной шаблон URL
 * разъехался бы при смене маршрута.
 */
export function tableRunPath(tableId: string): string {
  return `${tablePath(tableId)}/run`;
}

/**
 * «Назад в стол» из ведения: вкладка «Сцены» — рабочее место мастера, откуда
 * он пришёл в ведение. Это явный адрес, а не smart-back: контракт возврата
 * предсказуем при прямом входе и после перезагрузки.
 */
export function tableScenesPath(tableId: string): string {
  return `${tablePath(tableId)}?tab=scenes`;
}

/**
 * «Редактировать сцену» из ведения: библиотека сцены откроет редактор нужной
 * сцены поверх себя (`?scene=`), не ломая вкладку и её адрес.
 */
export function tableSceneEditorPath(tableId: string, sceneId: string): string {
  return `${tablePath(tableId)}?tab=scenes&scene=${encodeURIComponent(sceneId)}`;
}
