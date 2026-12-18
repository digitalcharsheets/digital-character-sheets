'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type SetStateAction,
} from 'react';

import type { SceneListData } from '@/components/scene/scene-client';

import {
  createSceneScrollMemory,
  pushSceneLibraryMarker,
  readSceneLibraryMarker,
  repairSceneLibraryHistory,
  replaceSceneLibraryMarker,
  resolveSceneLibraryScroll,
  resolveSceneLibraryState,
  sceneEditorFromViewerPlan,
  sceneHistoryScrollKey,
  sceneLibraryRole,
  sceneLibraryStateKey,
  sceneOverlayClosePlan,
  withSceneLibraryMarker,
  type SceneHistoryPlan,
  type SceneLibraryMarker,
  type SceneScrollMemory,
} from './scene-library-history';
import {
  readSceneLibraryUrl,
  writeSceneLibraryUrl,
  type SceneLibraryUrlState,
} from './scene-library-url';
import type { SceneLibraryController } from './use-scene-library';

/**
 * ─── LANDMARK: SCENE LIBRARY URL STATE ────────────────────────────────────
 * Оркестратор навигации вкладки «Сцены»: URL — единственный источник
 * состояния (глава, обзор, просмотр локации, просмотр сцены), а история
 * хранит слои и скролл.
 *
 * Переходы пользователя (глава, обзор, просмотры) кладут `pushState` с
 * каноническим адресом и меткой `dcsScenes`; нормализация, `scene=` и смена
 * слоя — `replaceState` без шага; закрытие в UI — `history.back()` или
 * `replaceState` у deep link; `popstate` восстанавливает слой и скролл.
 * Редактор вне истории: скролл под ним запоминается и возвращается после
 * «Готово». Скролл — у `main#main-content`: позиция пишется в `history.state`
 * (с полями Next.js) и в память «URL + глубина», восстанавливается после
 * рендера слоя; новый переход на страницу — с верха, оверлей скролл под собой
 * не меняет.
 */
export function useSceneLibraryUrl({
  list,
  library,
  viewerId,
  openViewer,
  setViewerId,
  openEditor,
  editorOpen,
}: {
  list: SceneListData | null;
  library: SceneLibraryController;
  viewerId: string | null;
  openViewer: (sceneId: string) => void;
  setViewerId: (sceneId: string | null) => void;
  openEditor: (sceneId: string) => void;
  editorOpen: boolean;
}) {
  const [locationViewerId, setLocationViewerId] = useState<string | null>(null);
  const viewerLocation =
    list && locationViewerId
      ? (list.locations.find((item) => item.id === locationViewerId) ?? null)
      : null;

  // Колбэки истории и скролла живут дольше рендера, поэтому свежие пропсы и
  // состояние читают через refs: переподписка обработчиков не нужна. Синхро-
  // низация — эффектом до остальных эффектов, чтобы к моменту восстановления
  // из адреса refs уже держали текущий рендер.
  const listRef = useRef(list);
  const libraryRef = useRef(library);
  const viewerLocationRef = useRef(viewerLocation);
  const viewerIdRef = useRef(viewerId);
  const openViewerRef = useRef(openViewer);
  const setViewerIdRef = useRef(setViewerId);
  const openEditorRef = useRef(openEditor);
  const editorOpenRef = useRef(editorOpen);

  const [scrollMemory] = useState<SceneScrollMemory>(createSceneScrollMemory);
  const markerRef = useRef<SceneLibraryMarker | null>(null);
  const urlHydratedRef = useRef(false);
  const hydratedRef = useRef(false);
  const [urlHydrated, setUrlHydrated] = useState(false);
  // Счётчик запросов скролла: «назад» на запись с тем же адресом не меняет
  // ключ состояния, и без тика эффект восстановления бы не перезапустился.
  const [scrollTick, setScrollTick] = useState(0);
  const pendingScrollRef = useRef<{ key: string; top: number } | null>(null);
  const scrollTimerRef = useRef<number | null>(null);

  // Каноническое состояние того, что отрисовано сейчас; адрес обязан ему
  // соответствовать, а нормализация пишет именно его.
  const viewerSceneId =
    viewerId !== null && list?.scenes.some((item) => item.id === viewerId)
      ? viewerId
      : null;
  const currentUrlState: SceneLibraryUrlState = viewerLocation
    ? {
        chapterId: viewerLocation.chapterId,
        locationId: viewerLocation.id,
        locationView: true,
        sceneViewId: viewerSceneId,
      }
    : library.openLocationId && library.currentLocation
      ? {
          chapterId: library.currentLocation.chapterId,
          locationId: library.openLocationId,
          locationView: false,
          sceneViewId: viewerSceneId,
        }
      : {
          chapterId: library.activeChapterId,
          locationId: null,
          locationView: false,
          sceneViewId: viewerSceneId,
        };
  const currentUrlStateKey = sceneLibraryStateKey(currentUrlState);
  const currentUrlStateRef = useRef(currentUrlState);

  useEffect(() => {
    listRef.current = list;
    libraryRef.current = library;
    viewerLocationRef.current = viewerLocation;
    viewerIdRef.current = viewerId;
    openViewerRef.current = openViewer;
    setViewerIdRef.current = setViewerId;
    openEditorRef.current = openEditor;
    editorOpenRef.current = editorOpen;
    currentUrlStateRef.current = currentUrlState;
  });

  const readCurrentMarker = useCallback((): SceneLibraryMarker | null => {
    return readSceneLibraryMarker(window.history.state) ?? markerRef.current;
  }, []);

  /**
   * Запомнить скролл текущей записи перед уходом: память вкладки обновляется
   * сразу, а `history.state` — через `replaceState` без смены адреса, чтобы
   * F5 и возврат по истории увидели позицию. Возвращает снятый `scrollTop`.
   */
  const saveCurrentScroll = useCallback((): number => {
    const top = getMain()?.scrollTop ?? 0;
    const marker = readCurrentMarker();
    scrollMemory.set(
      sceneHistoryScrollKey(window.location.href, marker?.depth ?? 0),
      top,
    );
    if (marker !== null) {
      const saved = { ...marker, scrollTop: top };
      markerRef.current = saved;
      window.history.replaceState(
        withSceneLibraryMarker(window.history.state, saved),
        '',
      );
    }
    return top;
  }, [readCurrentMarker, scrollMemory]);

  /**
   * Привести локальное состояние к разрешённому состоянию адреса: глава,
   * обзор/просмотр локации и просмотр сцены. Оверлей локации всегда лежит над
   * библиотекой (обзор под ним закрыт), а сцена открывается поверх того слоя,
   * который указан в адресе.
   */
  const applyResolved = useCallback((resolved: SceneLibraryUrlState) => {
    const data = listRef.current;
    if (!data) return;
    const location = resolved.locationId
      ? (data.locations.find((item) => item.id === resolved.locationId) ?? null)
      : null;
    if (location && resolved.locationView) {
      setLocationViewerId(location.id);
      libraryRef.current.closeLocation();
      libraryRef.current.setActiveChapterId(location.chapterId);
    } else {
      setLocationViewerId(null);
      if (location) {
        libraryRef.current.selectLocation(location.id);
      } else {
        libraryRef.current.closeLocation();
        if (resolved.chapterId) {
          libraryRef.current.setActiveChapterId(resolved.chapterId);
        }
      }
    }
    if (resolved.sceneViewId) {
      if (viewerIdRef.current !== resolved.sceneViewId) {
        openViewerRef.current(resolved.sceneViewId);
      }
    } else if (viewerIdRef.current !== null) {
      setViewerIdRef.current(null);
    }
  }, []);

  /**
   * Единый переход: сохранить скролл текущей записи, записать адрес и метку
   * (`push` — новая запись, `replace` — без шага), запомнить целевую позицию и
   * применить состояние. Оверлеи не сбрасывают скролл страницы под собой,
   * новые страницы (глава/обзор) начинаются с верха.
   */
  const navigate = useCallback(
    (
      target: SceneLibraryUrlState,
      mode: 'push' | 'replace',
      targetScroll?: number,
    ) => {
      const data = listRef.current;
      if (!data) return;
      const currentHref = window.location.href;
      const currentTop = saveCurrentScroll();
      const currentMarker =
        readCurrentMarker() ??
        replaceSceneLibraryMarker(null, {
          role: sceneLibraryRole(currentUrlStateRef.current),
          scrollTop: currentTop,
        });
      const resolved = resolveSceneLibraryState(
        target,
        data,
        libraryRef.current.activeChapterId,
      );
      const role = sceneLibraryRole(resolved);
      const overlay = role === 'locationView' || role === 'sceneView';
      const href = writeSceneLibraryUrl(currentHref, resolved);
      const entryScroll = targetScroll ?? (overlay ? currentTop : 0);
      const marker =
        mode === 'push'
          ? pushSceneLibraryMarker(currentMarker, {
              role,
              scrollTop: entryScroll,
            })
          : replaceSceneLibraryMarker(currentMarker, {
              role,
              scrollTop: entryScroll,
            });
      const nextState = withSceneLibraryMarker(window.history.state, marker);
      if (mode === 'push') window.history.pushState(nextState, '', href);
      else window.history.replaceState(nextState, '', href);
      markerRef.current = marker;
      scrollMemory.set(sceneHistoryScrollKey(href, marker.depth), entryScroll);
      if (mode === 'push' && !overlay) {
        resetScrollSoon();
      } else if (!overlay || mode === 'replace') {
        pendingScrollRef.current = {
          key: sceneLibraryStateKey(resolved),
          top: entryScroll,
        };
        setScrollTick((tick) => tick + 1);
      }
      applyResolved(resolved);
    },
    [
      applyResolved,
      readCurrentMarker,
      saveCurrentScroll,
      scrollMemory,
      setScrollTick,
    ],
  );

  // ─── ВОССТАНОВЛЕНИЕ ИЗ АДРЕСА ────────────────────────────────────────────

  // После загрузки списка один раз читаем `chapter`/`location`/`locationView`/
  // `sceneView` и восстанавливаем слой. Неизвестные id отбрасываем — эффект
  // нормализации ниже приведёт адрес к фактическому состоянию. `hydratedRef`
  // не даёт StrictMode восстановить выбор дважды, а метка из `history.state`
  // (F5) сохраняет глубину и скролл.
  useEffect(() => {
    if (list === null || hydratedRef.current) return;
    hydratedRef.current = true;
    const data = list;
    const target = readSceneLibraryUrl(window.location.search);
    const fallbackChapter =
      libraryRef.current.activeChapterId ?? data.chapters[0]?.id ?? null;
    const resolved = resolveSceneLibraryState(target, data, fallbackChapter);
    const role = sceneLibraryRole(resolved);
    const fromState = readSceneLibraryMarker(window.history.state);
    const baseMarker =
      fromState !== null && fromState.role === role ? fromState : null;
    const href = writeSceneLibraryUrl(window.location.href, resolved);
    const top = resolveSceneLibraryScroll({
      memory: scrollMemory,
      href,
      depth: baseMarker?.depth ?? 0,
      marker: baseMarker,
    });
    const marker = baseMarker
      ? { ...baseMarker, scrollTop: top }
      : replaceSceneLibraryMarker(null, { role, scrollTop: top });
    markerRef.current = marker;
    window.history.replaceState(
      withSceneLibraryMarker(window.history.state, marker),
      '',
      href,
    );
    pendingScrollRef.current = { key: sceneLibraryStateKey(resolved), top };
    urlHydratedRef.current = true;
    applyResolved(resolved);
    setUrlHydrated(true);
    setScrollTick((tick) => tick + 1);
  }, [applyResolved, list, scrollMemory]);

  // Попап браузера: читаем адрес и метку записи, к которой пришли. Если
  // пришли не на вкладку «Сцены» (или ушли на другую страницу), не вмешиваемся
  // — вкладку и маршрут обрабатывают `use-table-page`/Next.
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const data = listRef.current;
      if (!data) return;
      if (new URLSearchParams(window.location.search).get('tab') !== 'scenes') {
        return;
      }
      const target = readSceneLibraryUrl(window.location.search);
      const resolved = resolveSceneLibraryState(
        target,
        data,
        libraryRef.current.activeChapterId,
      );
      const role = sceneLibraryRole(resolved);
      const fromEvent = readSceneLibraryMarker(event.state);
      const baseMarker =
        fromEvent !== null && fromEvent.role === role ? fromEvent : null;
      const marker =
        baseMarker ?? replaceSceneLibraryMarker(null, { role, scrollTop: 0 });
      markerRef.current = marker;
      if (baseMarker === null) {
        // Запись без нашей метки (например, прямой вход до первого
        // восстановления): прикрепляем её, не меняя адрес.
        window.history.replaceState(
          withSceneLibraryMarker(window.history.state, marker),
          '',
        );
      }
      const href = writeSceneLibraryUrl(window.location.href, resolved);
      const top = resolveSceneLibraryScroll({
        memory: scrollMemory,
        href,
        depth: marker.depth,
        marker: baseMarker,
      });
      pendingScrollRef.current = { key: sceneLibraryStateKey(resolved), top };
      setScrollTick((tick) => tick + 1);
      applyResolved(resolved);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyResolved, scrollMemory]);

  // Адрес — зеркало состояния: автовыбор главы, невалидные/удалённые id,
  // исчезнувшая сцена или локация нормализуются `replaceState` без шага
  // истории. Пока адрес совпадает, лишней записи нет.
  useEffect(() => {
    if (!urlHydrated) return;
    const state = currentUrlStateRef.current;
    const role = sceneLibraryRole(state);
    const marker = markerRef.current;
    const href = writeSceneLibraryUrl(window.location.href, state);
    const needsMarker = marker === null || marker.role !== role;
    if (!needsMarker && href === window.location.href) return;
    const nextMarker = needsMarker
      ? replaceSceneLibraryMarker(marker, {
          role,
          scrollTop: getMain()?.scrollTop ?? 0,
        })
      : marker;
    markerRef.current = nextMarker;
    window.history.replaceState(
      withSceneLibraryMarker(window.history.state, nextMarker),
      '',
      href,
    );
    // Сцена могла исчезнуть из списка, пока её просмотр открыт: сбрасываем
    // висящий id, иначе закрытие просмотра опиралось бы на несуществующий слой.
    if (
      viewerIdRef.current !== null &&
      !listRef.current?.scenes.some((item) => item.id === viewerIdRef.current)
    ) {
      viewerIdRef.current = null;
      setViewerIdRef.current(null);
    }
  }, [currentUrlStateKey, urlHydrated]);

  // Отложенное восстановление скролла: ждём, пока отрисованный слой совпадёт
  // с целевым (список/обзор уже в DOM), и только тогда двигаем `main`.
  // Пока открыт редактор, позицию держим до его закрытия: под оверлеем
  // контента нет, и скролл применится к библиотеке/обзору после «Готово».
  useEffect(() => {
    if (!urlHydrated) return;
    const pending = pendingScrollRef.current;
    if (pending === null || pending.key !== currentUrlStateKey) return;
    if (editorOpenRef.current) return;
    pendingScrollRef.current = null;
    restoreScroll(pending.top);
  }, [currentUrlStateKey, editorOpen, scrollTick, urlHydrated]);

  // Скролл контейнера `main#main-content`: память вкладки — сразу, состояние
  // записи — с короткой задержкой (частые `replaceState` на каждый пиксель не
  // нужны), а на `pagehide` (F5/уход) позиция сбрасывается немедленно. Пока
  // открыт редактор или ждёт восстановления, события скролла не пишем: контент
  // под оверлеем в этот момент перестраивается и сжался бы до нуля.
  useEffect(() => {
    const main = getMain();
    if (!main) return;
    const remember = () => {
      if (
        !urlHydratedRef.current ||
        editorOpenRef.current ||
        pendingScrollRef.current !== null
      ) {
        return;
      }
      const marker = readCurrentMarker();
      if (marker === null) return;
      const top = main.scrollTop;
      scrollMemory.set(
        sceneHistoryScrollKey(window.location.href, marker.depth),
        top,
      );
      markerRef.current = { ...marker, scrollTop: top };
      if (scrollTimerRef.current !== null) return;
      scrollTimerRef.current = window.setTimeout(() => {
        scrollTimerRef.current = null;
        const current = markerRef.current;
        if (
          current === null ||
          !urlHydratedRef.current ||
          editorOpenRef.current ||
          pendingScrollRef.current !== null
        ) {
          return;
        }
        window.history.replaceState(
          withSceneLibraryMarker(window.history.state, {
            ...current,
            scrollTop: getMain()?.scrollTop ?? current.scrollTop,
          }),
          '',
        );
      }, 150);
    };
    const flush = () => {
      if (
        !urlHydratedRef.current ||
        editorOpenRef.current ||
        pendingScrollRef.current !== null
      ) {
        return;
      }
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      const marker = readCurrentMarker();
      if (marker === null) return;
      const top = getMain()?.scrollTop ?? 0;
      scrollMemory.set(
        sceneHistoryScrollKey(window.location.href, marker.depth),
        top,
      );
      const next = { ...marker, scrollTop: top };
      markerRef.current = next;
      window.history.replaceState(
        withSceneLibraryMarker(window.history.state, next),
        '',
      );
    };
    main.addEventListener('scroll', remember, { passive: true });
    window.addEventListener('pagehide', flush);
    return () => {
      main.removeEventListener('scroll', remember);
      window.removeEventListener('pagehide', flush);
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
    };
  }, [readCurrentMarker, scrollMemory]);

  // Роутер Next при восстановлении после popstate (RSC-ответ) может
  // переписать `history.state` без чужих полей — метка `dcsScenes` теряется.
  // Держим запись согласованной с адресом: если метки нет или она от другого
  // слоя, возвращаем её из последней известной (глубина/база) и канонизируем
  // адрес. Обычно проверка ничего не пишет; интервал нужен, потому что RSC
  // приходит асинхронно уже после нашего обработчика popstate.
  useEffect(() => {
    const repair = () => {
      if (!urlHydratedRef.current) return;
      const fixed = repairSceneLibraryHistory({
        href: window.location.href,
        search: window.location.search,
        state: window.history.state,
        marker: markerRef.current,
        scrollTop: getMain()?.scrollTop ?? 0,
      });
      if (fixed === null) return;
      markerRef.current = fixed.marker;
      window.history.replaceState(fixed.state, '', fixed.href);
    };
    repair();
    const timer = window.setInterval(repair, 250);
    return () => window.clearInterval(timer);
  }, []);

  // ─── ПЕРЕХОДЫ ПОЛЬЗОВАТЕЛЯ ───────────────────────────────────────────────

  // Сигнатура `setActiveChapterId` контроллера — `SetStateAction`: обёртка
  // принимает и id, и null/апдейтер, а пользовательский выбор главы пишет
  // новую запись истории; null просто отдаём контроллеру (автовыбор первой).
  const selectChapter = useCallback(
    (value: SetStateAction<string | null>) => {
      const chapterId =
        typeof value === 'function'
          ? value(libraryRef.current.activeChapterId)
          : value;
      if (!chapterId) {
        libraryRef.current.setActiveChapterId(chapterId);
        return;
      }
      const data = listRef.current;
      if (!data || !data.chapters.some((item) => item.id === chapterId)) {
        return;
      }
      const current = currentUrlStateRef.current;
      if (
        current.chapterId === chapterId &&
        current.locationId === null &&
        !current.locationView &&
        current.sceneViewId === null
      ) {
        return;
      }
      navigate(
        {
          chapterId,
          locationId: null,
          locationView: false,
          sceneViewId: null,
        },
        'push',
      );
    },
    [navigate],
  );

  const openLocation = useCallback(
    (locationId: string) => {
      const location = listRef.current?.locations.find(
        (item) => item.id === locationId,
      );
      if (!location) return;
      navigate(
        {
          chapterId: location.chapterId,
          locationId: location.id,
          locationView: false,
          sceneViewId: null,
        },
        'push',
      );
    },
    [navigate],
  );

  const openLocationViewer = useCallback(
    (locationId: string) => {
      const location = listRef.current?.locations.find(
        (item) => item.id === locationId,
      );
      if (!location) return;
      navigate(
        {
          chapterId: location.chapterId,
          locationId: location.id,
          locationView: true,
          sceneViewId: null,
        },
        'push',
      );
    },
    [navigate],
  );

  /**
   * Скролл страницы под закрываемым оверлеем. Если текущий слой — оверлей,
   * `main` всё это время оставался на позиции страницы под ним, и её и надо
   * вернуть; для deep link страницы под оверлеем нет — смотрим память по
   * целевому адресу (обычно её нет, тогда верх).
   */
  const replaceScrollTop = useCallback(
    (target: SceneLibraryUrlState): number => {
      const role = sceneLibraryRole(currentUrlStateRef.current);
      if (role === 'locationView' || role === 'sceneView') {
        return getMain()?.scrollTop ?? 0;
      }
      const data = listRef.current;
      const resolved = data
        ? resolveSceneLibraryState(
            target,
            data,
            libraryRef.current.activeChapterId,
          )
        : target;
      const href = writeSceneLibraryUrl(window.location.href, resolved);
      const marker = readCurrentMarker();
      return resolveSceneLibraryScroll({
        memory: scrollMemory,
        href,
        depth: marker?.depth ?? 0,
        marker: null,
      });
    },
    [readCurrentMarker, scrollMemory],
  );

  /**
   * Уйти из верхнего оверлея/обзора в библиотеку: если запись под ним наша —
   * `back` на нужное число шагов, иначе (deep link) переписать запись в
   * библиотеку. Общий путь для крестиков, «Назад» и «Открыть обзор».
   */
  const leaveToLibrary = useCallback(
    (plan: SceneHistoryPlan) => {
      if (plan.kind === 'back') {
        goBack(plan.steps);
        return;
      }
      const current = currentUrlStateRef.current;
      const target: SceneLibraryUrlState = {
        chapterId: current.chapterId,
        locationId: null,
        locationView: false,
        sceneViewId: null,
      };
      navigate(target, 'replace', replaceScrollTop(target));
    },
    [navigate, replaceScrollTop],
  );

  const closeLocationViewer = useCallback(
    () => leaveToLibrary(sceneOverlayClosePlan(readCurrentMarker())),
    [leaveToLibrary, readCurrentMarker],
  );

  const closeLocationOverview = closeLocationViewer;

  const openViewerLocationOverview = useCallback(() => {
    const location = viewerLocationRef.current;
    if (!location) return;
    navigate(
      {
        chapterId: location.chapterId,
        locationId: location.id,
        locationView: false,
        sceneViewId: null,
      },
      'replace',
    );
  }, [navigate]);

  const openSceneViewer = useCallback(
    (sceneId: string) => {
      const data = listRef.current;
      if (!data || !data.scenes.some((item) => item.id === sceneId)) return;
      navigate({ ...currentUrlStateRef.current, sceneViewId: sceneId }, 'push');
    },
    [navigate],
  );

  const closeSceneViewer = useCallback(() => {
    const plan = sceneOverlayClosePlan(readCurrentMarker());
    if (plan.kind === 'back') {
      goBack(plan.steps);
      return;
    }
    const target: SceneLibraryUrlState = {
      ...currentUrlStateRef.current,
      sceneViewId: null,
    };
    navigate(target, 'replace', replaceScrollTop(target));
  }, [navigate, readCurrentMarker, replaceScrollTop]);

  /**
   * Открыть редактор поверх библиотеки/обзора. Редактор вне истории, но
   * страница под ним на время скрывается, поэтому скролл запоминаем заранее
   * и восстанавливаем, когда редактор закроется.
   */
  const openSceneEditor = useCallback(
    (sceneId: string) => {
      const top = saveCurrentScroll();
      if (urlHydratedRef.current) {
        pendingScrollRef.current = {
          key: sceneLibraryStateKey(currentUrlStateRef.current),
          top,
        };
        setScrollTick((tick) => tick + 1);
      }
      openEditorRef.current(sceneId);
    },
    [saveCurrentScroll, setScrollTick],
  );

  /** Выход из просмотра в редактор: «Готово» вернёт в библиотеку/обзор. */
  const closeViewerForEditor = useCallback(
    () => leaveToLibrary(sceneEditorFromViewerPlan(readCurrentMarker())),
    [leaveToLibrary, readCurrentMarker],
  );

  // Библиотека получает обёрнутые переходы (глава/обзор пишут историю);
  // остальные её методы остаются прежними.
  const navigationLibrary: SceneLibraryController = {
    ...library,
    setActiveChapterId: selectChapter,
    selectLocation: openLocation,
  };

  return {
    locationViewerId,
    viewerLocation,
    navigationLibrary,
    openLocationViewer,
    closeLocationViewer,
    openViewerLocationOverview,
    closeLocationOverview,
    openSceneViewer,
    closeSceneViewer,
    openSceneEditor,
    closeViewerForEditor,
  };
}

/** Восстановить скролл после коммита слоя: сразу и на следующем кадре. */
function restoreScroll(top: number): void {
  const apply = () => {
    const main = getMain();
    if (main) main.scrollTop = Math.max(0, top);
  };
  apply();
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => {
    apply();
    requestAnimationFrame(apply);
  });
}

/**
 * Новый переход на страницу начинается с верха, но сброс откладываем на кадр:
 * ленивые превью ниже сгиба (`ScenePreview` через IntersectionObserver)
 * успевают увидеть строки на унаследованной позиции и загрузиться. Мгновенный
 * сброс до первого layout оставлял бы строки мобильного обзора за пределами
 * viewport+rootMargin.
 */
function resetScrollSoon(): void {
  const reset = () => {
    const main = getMain();
    if (main) main.scrollTop = 0;
  };
  if (typeof requestAnimationFrame !== 'function') {
    reset();
    return;
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(reset);
  });
}

/** Контейнер прокрутки страниц стола: `AppFrame` вешает id на `main`. */
function getMain(): HTMLElement | null {
  return typeof document === 'undefined'
    ? null
    : document.getElementById('main-content');
}

/** `history.back()` для одного шага, `go(-steps)` для возврата на страницу. */
function goBack(steps: number): void {
  if (steps <= 1) window.history.back();
  else window.history.go(-steps);
}
