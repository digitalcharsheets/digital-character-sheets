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
 * Вход в ведение сразу на нужной сцене (кнопки «Вести игру» в просмотре и
 * редакторе): `?scene=` читает GM-RUN при загрузке, валидирует и чистит
 * адрес, чтобы F5 не повторял активацию.
 */
export function sceneRunPath(tableId: string, sceneId: string): string {
  return `${tableRunPath(tableId)}?scene=${encodeURIComponent(sceneId)}`;
}

/**
 * Вкладка «Сцены» стола. Это не цель кнопки «Назад» из ведения: возврат идёт
 * по истории (`useBackNavigation().navigateBackTo(tablePath)`), поэтому
 * восстанавливает ту вкладку и слой, откуда мастер пришёл в ведение. Адрес
 * нужен явным переходам — например, «Перейти к сценам» из пустого ведения.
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
