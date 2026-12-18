import { isChapterId, isLocationId, isSceneId } from '@/lib/storage/shared';

/**
 * ─── LANDMARK: SCENE LIBRARY URL ──────────────────────────────────────────
 * Навигация вкладки «Сцены» живёт в адресе: выбранная глава (`chapter`),
 * открытый обзор локации (`location`), полноэкранный просмотр локации
 * (`locationView=1`) и просмотр сцены поверх (`sceneView=sc_…`). Так F5 и
 * deep link возвращают мастера туда, где он был, а браузерная история ходит
 * по этим состояниям. Редактор в адрес не входит: его одноразовый deep link —
 * отдельный `scene=`.
 *
 * Адрес — единственный источник при восстановлении, поэтому чтение и запись
 * симметричны: `read` отбрасывает невалидные id, `write` удаляет отсутствующие
 * параметры и не трогает `tab`, `scene`, прочие параметры и hash. Компонент
 * пишет адрес через `window.history`, который не обновляет `useSearchParams`,
 * поэтому и читает, и пишет `window.location` напрямую.
 */
export interface SceneLibraryUrlState {
  chapterId: string | null;
  locationId: string | null;
  locationView: boolean;
  /** Просмотр сцены (SceneViewer), а не редактор: `scene=` остаётся редактору. */
  sceneViewId: string | null;
}

/**
 * Разобрать адрес библиотеки: `chapter`/`location`/`sceneView` принимаются
 * только в каноническом формате id, иначе считаются отсутствующими. Просмотр
 * локации без валидной локации — мусор в адресе, а не режим, поэтому
 * `locationView` без `location` не поднимается. Просмотр сцены без валидной
 * сцены тоже отбрасывается, а без локации допустим: сцену можно открыть из
 * библиотеки, а не только с карты локации.
 */
export function readSceneLibraryUrl(search: string): SceneLibraryUrlState {
  const params = new URLSearchParams(search);
  const rawChapter = params.get('chapter');
  const rawLocation = params.get('location');
  const rawSceneView = params.get('sceneView');
  const chapterId = isChapterId(rawChapter) ? rawChapter : null;
  const locationId = isLocationId(rawLocation) ? rawLocation : null;
  return {
    chapterId,
    locationId,
    locationView: locationId !== null && params.get('locationView') === '1',
    sceneViewId: isSceneId(rawSceneView) ? rawSceneView : null,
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
  const sceneViewId = isSceneId(state.sceneViewId) ? state.sceneViewId : null;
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
  if (sceneViewId) params.set('sceneView', sceneViewId);
  else params.delete('sceneView');
  const query = params.toString();
  return `${base}${query ? `?${query}` : ''}${hash}`;
}
