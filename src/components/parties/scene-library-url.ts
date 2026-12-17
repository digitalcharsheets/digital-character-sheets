import { isChapterId, isLocationId } from '@/lib/storage/shared';

/**
 * ─── LANDMARK: SCENE LIBRARY URL ──────────────────────────────────────────
 * Навигация вкладки «Сцены» живёт в адресе: выбранная глава (`chapter`),
 * открытый обзор локации (`location`) и полноэкранный просмотр локации
 * (`locationView=1`). Так F5 и deep link возвращают мастера туда, где он был,
 * а браузерная история не обрастает шагами от каждого клика.
 *
 * Адрес — единственный источник при восстановлении, поэтому чтение и запись
 * симметричны: `read` отбрасывает невалидные id, `write` удаляет отсутствующие
 * параметры и не трогает `tab`, `scene`, прочие параметры и hash. Компонент
 * пишет адрес через `window.history.replaceState`, который не обновляет
 * `useSearchParams`, поэтому и читает, и пишет `window.location` напрямую.
 */
export interface SceneLibraryUrlState {
  chapterId: string | null;
  locationId: string | null;
  locationView: boolean;
}

/**
 * Разобрать адрес библиотеки: `chapter`/`location` принимаются только в
 * каноническом формате id (`ch_…`/`loc_…` + 10 Crockford), иначе считаются
 * отсутствующими. Просмотр локации без валидной локации — мусор в адресе, а
 * не режим, поэтому `locationView` без `location` не поднимается.
 */
export function readSceneLibraryUrl(search: string): SceneLibraryUrlState {
  const params = new URLSearchParams(search);
  const rawChapter = params.get('chapter');
  const rawLocation = params.get('location');
  const chapterId = isChapterId(rawChapter) ? rawChapter : null;
  const locationId = isLocationId(rawLocation) ? rawLocation : null;
  return {
    chapterId,
    locationId,
    locationView: locationId !== null && params.get('locationView') === '1',
  };
}

/**
 * Записать навигацию библиотеки в адрес, сохранив остальные параметры и hash.
 * `null` удаляет параметр; `locationView` попадает в адрес только вместе с
 * локацией. Невалидные id в `state` трактуются как отсутствующие, чтобы адрес
 * никогда не получал мусор из состояния.
 *
 * Чистая функция: возвращает новый href и ничего не делает с `window`, — так
 * её можно проверить без браузера и переиспользовать в любом месте.
 */
export function writeSceneLibraryUrl(
  href: string,
  state: SceneLibraryUrlState,
): string {
  const chapterId = isChapterId(state.chapterId) ? state.chapterId : null;
  const locationId = isLocationId(state.locationId) ? state.locationId : null;
  const hashIndex = href.indexOf('#');
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : '';
  const beforeHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
  const queryIndex = beforeHash.indexOf('?');
  const base = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;
  const params = new URLSearchParams(
    queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : '',
  );
  if (chapterId) params.set('chapter', chapterId);
  else params.delete('chapter');
  if (locationId) params.set('location', locationId);
  else params.delete('location');
  if (locationId && state.locationView) params.set('locationView', '1');
  else params.delete('locationView');
  const query = params.toString();
  return `${base}${query ? `?${query}` : ''}${hash}`;
}
