'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { SceneListData } from '@/components/scene/scene-client';

import { readSceneLibraryUrl, writeSceneLibraryUrl } from './scene-library-url';
import type { SceneLibraryController } from './use-scene-library';

/**
 * ─── LANDMARK: SCENE LIBRARY URL STATE ────────────────────────────────────
 * URL-состояние вкладки «Сцены» и слой просмотра локации: выбранная глава,
 * открытый обзор и полноэкранный просмотр переживают F5. Хук держит id
 * просмотра локации (он не хранится в `useSceneLibrary`), один раз
 * восстанавливает навигацию после загрузки списка и пишет её обратно в адрес.
 *
 * `history.replaceState` не обновляет `useSearchParams` и не плодит шагов
 * истории, поэтому адрес читается и пишется через `window.location`. Сцена и
 * чужие параметры сохраняются helper'ом: глубокий вход `?scene=` их не теряет.
 * Глава под открытым просмотром выбирается по самой локации, чтобы после
 * закрытия просмотра библиотека оказалась на нужной главе.
 */
export function useSceneLibraryUrl({
  list,
  library,
  setViewerId,
}: {
  list: SceneListData | null;
  library: Pick<
    SceneLibraryController,
    | 'activeChapterId'
    | 'currentLocation'
    | 'openLocationId'
    | 'selectLocation'
    | 'setActiveChapterId'
  >;
  setViewerId: (sceneId: string | null) => void;
}) {
  const [locationViewerId, setLocationViewerId] = useState<string | null>(null);
  const viewerLocation =
    list && locationViewerId
      ? (list.locations.find((item) => item.id === locationViewerId) ?? null)
      : null;
  const openLocationViewer = useCallback(
    (locationId: string) => {
      // Если сцена ещё висит в состоянии (грузится/закрывается), карточка
      // локации не должна открывать просмотр под ней: сбрасываем сцену.
      setViewerId(null);
      setLocationViewerId(locationId);
    },
    [setViewerId],
  );
  const closeLocationViewer = useCallback(() => setLocationViewerId(null), []);
  const { selectLocation, setActiveChapterId } = library;
  const openViewerLocationOverview = useCallback(() => {
    if (!viewerLocation) return;
    const id = viewerLocation.id;
    setLocationViewerId(null);
    selectLocation(id);
  }, [selectLocation, viewerLocation]);

  // Навигация по вкладке переживает F5: после загрузки списка один раз читаем
  // `chapter`/`location`/`locationView` и восстанавливаем выбор. Неизвестные id
  // отбрасываем — эффект записи ниже нормализует адрес по фактическому
  // состоянию. `hydratedRef` не даёт StrictMode восстановить выбор дважды.
  const hydratedRef = useRef(false);
  const [urlHydrated, setUrlHydrated] = useState(false);
  const restoreLibraryFromUrl = useCallback(
    (data: SceneListData) => {
      const initial = readSceneLibraryUrl(window.location.search);
      const location = initial.locationId
        ? data.locations.find((item) => item.id === initial.locationId)
        : undefined;
      const chapter = initial.chapterId
        ? data.chapters.find((item) => item.id === initial.chapterId)
        : undefined;
      if (initial.locationView && location) {
        // Просмотр локации не открывает обзор: под ним остаётся библиотека,
        // поэтому главу выбираем по самой локации.
        setLocationViewerId(location.id);
        setActiveChapterId(location.chapterId);
      } else if (location) {
        selectLocation(location.id);
      } else if (chapter) {
        setActiveChapterId(chapter.id);
      }
      setUrlHydrated(true);
    },
    [selectLocation, setActiveChapterId],
  );
  useEffect(() => {
    if (list === null || hydratedRef.current) return;
    hydratedRef.current = true;
    restoreLibraryFromUrl(list);
  }, [list, restoreLibraryFromUrl]);

  // Адрес — зеркало навигации: глава, открытый обзор или просмотр локации.
  // `scene` и чужие параметры сохраняет helper, поэтому глубокий вход не
  // теряет их, пока эффект в редакторе убирает `scene`. `replaceState` не
  // плодит шагов истории: F5 сохраняет состояние, «назад» ведёт на прошлую
  // страницу.
  useEffect(() => {
    if (!urlHydrated) return;
    // `viewerLocation` пуст, если локацию удалили: адрес получает библиотеку
    // (или обзор), поэтому `locationView` в нём не остаётся.
    const next = writeSceneLibraryUrl(
      window.location.href,
      locationViewerId && viewerLocation
        ? {
            chapterId: viewerLocation.chapterId,
            locationId: viewerLocation.id,
            locationView: true,
          }
        : library.openLocationId && library.currentLocation
          ? {
              chapterId: library.currentLocation.chapterId,
              locationId: library.openLocationId,
              locationView: false,
            }
          : {
              chapterId: library.activeChapterId,
              locationId: null,
              locationView: false,
            },
    );
    // Адрес уже совпадает с состоянием — лишний replaceState не нужен.
    if (next !== window.location.href) {
      window.history.replaceState(window.history.state, '', next);
    }
  }, [
    urlHydrated,
    locationViewerId,
    viewerLocation,
    library.activeChapterId,
    library.currentLocation,
    library.openLocationId,
  ]);

  return {
    locationViewerId,
    viewerLocation,
    openLocationViewer,
    closeLocationViewer,
    openViewerLocationOverview,
  };
}
