// src/context/characters/use-character-freshness.ts
'use client';

import { useCallback, useEffect, useRef, type RefObject } from 'react';

import {
  ifNoneMatchHeaders,
  mergeServerCharacters,
  shouldApplyServerCharacter,
} from '@/lib/character-freshness';
import type { CharacterListMode } from '@/lib/characters/shared';
import {
  CHARACTERS_CHANNEL,
  parseCharacterChannelMessage,
} from '@/lib/freshness-channel';
import { pollDelay } from '@/lib/freshness-poll';
import type { LocalUser } from '@/lib/local-storage';
import { logConsole } from '@/lib/log';
import type { SaveQueue } from '@/lib/storage/client';
import type { Character } from '@/lib/types';

import type { RefreshReason, RefreshResult } from './context';
import {
  characterListUrl,
  CHARACTERS_LOAD_TIMEOUT_MS,
  createFetchTimeout,
  type ApplyCharacters,
  type RemotePending,
} from './internal';

interface CharacterFreshnessDeps {
  user: LocalUser | null;
  pathname: string;
  applyCharacters: ApplyCharacters;
  setLoadError: (value: boolean) => void;
  charactersRef: RefObject<Character[]>;
  userRef: RefObject<LocalUser | null>;
  saveQueueRef: RefObject<SaveQueue<Character> | null>;
  hasUnsavedChangesRef: RefObject<boolean>;
  remotePendingRef: RefObject<RemotePending | null>;
  applyDeferredRef: RefObject<() => void>;
  channelRef: RefObject<BroadcastChannel | null>;
  listEtagRef: RefObject<string | null>;
  characterEtagsRef: RefObject<Map<string, string>>;
  lastCharactersLoadRef: RefObject<number>;
  /** Какой список нужен текущему маршруту: карточки или полные листы. */
  listMode: CharacterListMode;
  /** Список текущего режима уже загружен: до этого свежесть не трогает сеть. */
  ready: boolean;
}

export function useCharacterFreshness({
  user,
  pathname,
  applyCharacters,
  setLoadError,
  charactersRef,
  userRef,
  saveQueueRef,
  hasUnsavedChangesRef,
  remotePendingRef,
  applyDeferredRef,
  channelRef,
  listEtagRef,
  characterEtagsRef,
  lastCharactersLoadRef,
  listMode,
  ready,
}: CharacterFreshnessDeps) {
  // Режим на момент старта запроса: ответ, пришедший после переключения
  // «карточки ↔ полные листы», не должен лечь в чужое состояние.
  const listModeRef = useRef(listMode);
  useEffect(() => {
    listModeRef.current = listMode;
  }, [listMode]);
  /**
   * LANDMARK: CHARACTERS_REFRESH_STATE
   * Не идёт ли запрос списка сейчас. Нужно, чтобы «освежение» на дашборде
   * (возврат фокуса, возврат с листа) не дублировало загрузку, которую
   * только что сделал bootstrap, и не плодило параллельные GET.
   */
  const refreshInFlightRef = useRef(false);
  /**
   * LANDMARK: CHARACTERS_FRESHNESS_REFS
   * Отдельный in-flight на лист, время его последней загрузки и ссылки на
   * сами refresh-функции: канал вкладок и отложенное обновление не должны
   * зависеть от идентичности колбэков в замыкании эффекта.
   */
  const characterRefreshInFlightRef = useRef<Set<string>>(new Set());
  const characterLoadedAtRef = useRef<Map<string, number>>(new Map());
  const refreshCharactersRef = useRef<
    ((reason?: RefreshReason) => Promise<RefreshResult>) | null
  >(null);
  const refreshCharacterRef = useRef<
    ((id: string, reason?: RefreshReason) => Promise<RefreshResult>) | null
  >(null);

  /**
   * ─── LANDMARK: CHARACTERS_CROSS_TAB_REFRESH ───────────────────────────────
   * Перечитать список персонажей с сервера. Нужен потому, что персонажи
   * живут только в состоянии провайдера и грузятся один раз на документ:
   * при SPA-переходе «лист → дашборд» провайдер не перемонтируется, и
   * изменения из другой вкладки/устройства не видны до перезагрузки
   * (наглядно: во втором окне создали персонажа — в первом на дашборде его
   * нет до F5).
   *
   * Безопасность: не трогаем список, если есть несохранённые правки или
   * очередь сохранений — иначе перезапись состояния могла бы откатить
   * правки, которые ещё летят на сервер.
   */
  const refreshCharacters = useCallback(
    async (reason: RefreshReason = 'focus'): Promise<RefreshResult> => {
      if (!userRef.current || !ready) return 'skipped';
      // Чужое обновление при грязной форме или непустой очереди не применяем
      // и не показываем баннер: оно применится одно, после сохранения.
      if (hasUnsavedChangesRef.current || saveQueueRef.current?.hasPending()) {
        remotePendingRef.current = { kind: 'list' };
        void saveQueueRef.current
          ?.idle()
          .then(() => applyDeferredRef.current());
        return 'skipped';
      }
      if (refreshInFlightRef.current) return 'skipped';
      // Повторный GET в пределах 300 мс после загрузки не нужен; возврат на
      // дашборд и явный retry передают причину, которая это окно обходит.
      const modeAtStart = listModeRef.current;
      const bypassDedupe =
        reason === 'dashboard' || reason === 'retry' || reason === 'language';
      if (!bypassDedupe && Date.now() - lastCharactersLoadRef.current < 300) {
        return 'skipped';
      }

      refreshInFlightRef.current = true;
      const timeout = createFetchTimeout(CHARACTERS_LOAD_TIMEOUT_MS);
      try {
        const res = await fetch(characterListUrl(modeAtStart), {
          cache: 'no-store',
          headers: ifNoneMatchHeaders(listEtagRef.current),
          signal: timeout.signal,
        });
        // 304 — список не изменился: тело не читаем и состояние не трогаем.
        if (res.status === 304) {
          lastCharactersLoadRef.current = Date.now();
          return 'not-modified';
        }
        // 401 не разлогиниваем отсюда: сессией владеет bootstrap-эффект.
        if (res.status === 401) return 'unauthorized';
        if (!res.ok) {
          if (charactersRef.current.length === 0) setLoadError(true);
          return 'error';
        }
        const data = (await res.json()) as Character[];
        if (!Array.isArray(data)) return 'error';
        // Пока шёл запрос, маршрут сменил режим — ответ уже не в тот список.
        if (listModeRef.current !== modeAtStart) return 'skipped';
        listEtagRef.current = res.headers.get('etag');
        // Запоздавший GET не должен откатить уже показанную версию листа.
        applyCharacters((prev) => mergeServerCharacters(data, prev));
        setLoadError(false);
        lastCharactersLoadRef.current = Date.now();
        return 'ok';
      } catch (error) {
        logConsole(
          'error',
          'client.characters.refresh.failed',
          'Failed to refresh characters:',
          error,
        );
        // Не прячем уже показанные листы из-за разового сбоя — экран ошибки
        // нужен только когда показать нечего.
        if (charactersRef.current.length === 0) setLoadError(true);
        return 'error';
      } finally {
        timeout.clear();
        refreshInFlightRef.current = false;
      }
    },
    [
      applyCharacters,
      applyDeferredRef,
      charactersRef,
      hasUnsavedChangesRef,
      lastCharactersLoadRef,
      listEtagRef,
      ready,
      remotePendingRef,
      saveQueueRef,
      setLoadError,
      userRef,
    ],
  );

  /**
   * ─── LANDMARK: CHARACTER_REFRESH_ONE ──────────────────────────────────────
   * Перечитать ОДИН лист, а не весь список: страница листа не должна зависеть
   * от чужих персонажей и их объёма. `ETag` даёт `304` без тела; `404` значит,
   * что лист удалили/заархивировали в другом месте — убираем его из состояния,
   * и страница показывает штатное «не найден».
   *
   * Гейт тот же, что у списка: при грязной форме или непустой очереди обновление
   * откладывается и применяется после сохранения.
   */
  const refreshCharacter = useCallback(
    async (
      id: string,
      reason: RefreshReason = 'focus',
    ): Promise<RefreshResult> => {
      if (!userRef.current || !ready || listMode !== 'full') return 'skipped';
      if (hasUnsavedChangesRef.current || saveQueueRef.current?.hasPending()) {
        remotePendingRef.current = { kind: 'character', id };
        void saveQueueRef.current
          ?.idle()
          .then(() => applyDeferredRef.current());
        return 'skipped';
      }
      if (characterRefreshInFlightRef.current.has(id)) return 'skipped';
      // Листа нет в аккаунте (например, демо-лист): перечитывать нечего.
      if (!charactersRef.current.some((item) => item.id === id))
        return 'skipped';
      const bypassDedupe = reason === 'dashboard' || reason === 'retry';
      if (
        !bypassDedupe &&
        Date.now() - (characterLoadedAtRef.current.get(id) ?? 0) < 300
      ) {
        return 'skipped';
      }

      characterRefreshInFlightRef.current.add(id);
      const timeout = createFetchTimeout(CHARACTERS_LOAD_TIMEOUT_MS);
      try {
        const res = await fetch(`/api/characters/${encodeURIComponent(id)}`, {
          cache: 'no-store',
          headers: ifNoneMatchHeaders(characterEtagsRef.current.get(id)),
          signal: timeout.signal,
        });
        if (res.status === 304) return 'not-modified';
        if (res.status === 404) {
          characterEtagsRef.current.delete(id);
          applyCharacters((prev) => prev.filter((item) => item.id !== id));
          return 'missing';
        }
        if (res.status === 401) return 'unauthorized';
        if (!res.ok) return 'error';
        const incoming = (await res.json()) as Character;
        // Пока шёл GET, ушли с листа/сменили режим — не применяем в чужой список.
        if (listModeRef.current !== 'full') return 'skipped';
        const etag = res.headers.get('etag');
        if (etag) characterEtagsRef.current.set(id, etag);
        else characterEtagsRef.current.delete(id);
        // Ответ на GET, начатый до собственного PUT, не откатывает экран.
        applyCharacters((prev) =>
          prev.map((item) =>
            item.id === id && shouldApplyServerCharacter(incoming, item)
              ? incoming
              : item,
          ),
        );
        characterLoadedAtRef.current.set(id, Date.now());
        return 'ok';
      } catch (error) {
        logConsole(
          'error',
          'client.character.refresh.failed',
          'Failed to refresh character:',
          error,
        );
        return 'error';
      } finally {
        timeout.clear();
        characterRefreshInFlightRef.current.delete(id);
      }
    },
    [
      applyCharacters,
      applyDeferredRef,
      characterEtagsRef,
      charactersRef,
      hasUnsavedChangesRef,
      listMode,
      ready,
      remotePendingRef,
      saveQueueRef,
      userRef,
    ],
  );

  /**
   * LANDMARK: APPLY_DEFERRED_REMOTE
   * Отложенное чужое обновление применяется один раз и только когда своих
   * несохранённых правок нет и очередь пуста. Неудачное сохранение держит
   * гейт (оно остаётся в `failed`), поэтому «застрявшая» ошибка не запирает
   * свежесть навсегда — повтор из тоста снимет её.
   */
  const applyDeferredRemote = useCallback(() => {
    const pending = remotePendingRef.current;
    if (!pending) return;
    if (hasUnsavedChangesRef.current) return;
    if (saveQueueRef.current?.hasPending()) return;
    remotePendingRef.current = null;
    // На дашборде (summary) отдельный лист не перечитываем: обновляем список
    // карточек — он и так лёгкий, а полный лист здесь не нужен.
    if (pending.kind === 'list' || listModeRef.current === 'summary') {
      void refreshCharactersRef.current?.('focus');
    } else {
      void refreshCharacterRef.current?.(pending.id, 'focus');
    }
  }, [hasUnsavedChangesRef, remotePendingRef, saveQueueRef]);

  useEffect(() => {
    applyDeferredRef.current = applyDeferredRemote;
    refreshCharactersRef.current = refreshCharacters;
    refreshCharacterRef.current = refreshCharacter;
  }, [
    applyDeferredRef,
    applyDeferredRemote,
    refreshCharacters,
    refreshCharacter,
  ]);

  /**
   * LANDMARK: CHARACTERS_CHANNEL
   * Приём сообщений другой вкладки: список перечитывается целиком, лист —
   * только этот. Гейт грязных форм и очереди живёт в refresh-функциях, поэтому
   * чужое сообщение не затирает ввод; нет `BroadcastChannel` — живём на опросе.
   * Своё сообщение отправителю не приходит (поведение API), эха нет.
   */
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof BroadcastChannel === 'undefined'
    ) {
      return;
    }
    const channel = new BroadcastChannel(CHARACTERS_CHANNEL);
    channel.onmessage = (event: MessageEvent) => {
      const message = parseCharacterChannelMessage(event.data);
      if (!message || !userRef.current || !ready) return;
      if (message.type === 'list') {
        void refreshCharactersRef.current?.('cross-tab');
        return;
      }
      // В summary-режиме на дашборде полный лист не нужен: карточка могла
      // измениться (имя/mtime/подпись), поэтому обновляем весь список.
      if (listMode === 'summary') {
        void refreshCharactersRef.current?.('cross-tab');
        return;
      }
      const local = charactersRef.current.find(
        (item) => item.id === message.id,
      );
      // Новый лист, о котором эта вкладка ещё не знает: обновляем список.
      if (!local) {
        void refreshCharactersRef.current?.('cross-tab');
        return;
      }
      // Уже показана та же или более новая версия — запрос не нужен.
      if (
        typeof message.rev === 'number' &&
        typeof local.rev === 'number' &&
        local.rev >= message.rev
      ) {
        return;
      }
      void refreshCharacterRef.current?.(message.id, 'cross-tab');
    };
    channelRef.current = channel;
    return () => {
      channelRef.current = null;
      channel.close();
    };
  }, [channelRef, charactersRef, listMode, ready, userRef]);

  /**
   * ─── LANDMARK: DASHBOARD_REFRESH_ON_VISIT ─────────────────────────────────
   * Возврат на дашборд (в т.ч. SPA-переход с листа) перечитывает список.
   * Без этого персонаж, созданный в другой вкладке/на другом устройстве,
   * «не существовал» до перезагрузки страницы.
   *
   * `isLoaded` в зависимостях не нужен: bootstrap уже отметил время загрузки,
   * и `refreshCharacters` сам пропустит повторный GET сразу после неё.
   */
  useEffect(() => {
    if (!user || pathname !== '/' || !ready || listMode !== 'summary') return;
    // Bootstrap только что загрузил список — не дублируем GET в том же тике.
    if (Date.now() - lastCharactersLoadRef.current < 300) return;
    void refreshCharacters('dashboard');
  }, [
    pathname,
    user,
    ready,
    listMode,
    refreshCharacters,
    lastCharactersLoadRef,
  ]);

  /**
   * LANDMARK: FRESHNESS_TRIGGERS
   * Возврат в приложение перечитывает данные: `visibilitychange`, `focus`,
   * `pageshow` с `persisted` (bfcache) и `online`. На дашборде — список, на
   * листе — только этот лист. Гейт грязных форм и очереди живёт внутри
   * refresh-функций: при несохранённом вводе обновление откладывается, а не
   * затирает правки.
   */
  useEffect(() => {
    if (!user || !ready) return;
    const sheetId = /^\/character\/([^/]+)/.exec(pathname ?? '')?.[1];
    const isDashboard = pathname === '/';
    if (!isDashboard && !sheetId) return;

    const refresh = () => {
      // Скрытая вкладка не перечитывает: возврат видимости вызовет refresh.
      if (document.visibilityState === 'hidden') return;
      if (isDashboard) void refreshCharacters('focus');
      else if (sheetId) void refreshCharacter(sheetId, 'focus');
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('online', refresh);
    };
  }, [pathname, user, ready, refreshCharacters, refreshCharacter]);

  /**
   * LANDMARK: CHARACTERS_POLLING
   * Телефон и ПК не делят ни канал, ни bfcache: изменения приходят опросом.
   * Опрашиваются только `/` и страница листа, только авторизованный
   * пользователь и видимая вкладка. Интервал 20 с с разбросом ±20 % даёт не
   * больше трёх запросов в минуту; `304` почти ничего не стоит. Ошибки и 5xx
   * растягивают паузу до 300 с, успех возвращает обычный ритм, `401`
   * останавливает опрос до следующего монтирования.
   */
  useEffect(() => {
    if (!user || typeof window === 'undefined' || !ready) return;
    const sheetId = /^\/character\/([^/]+)/.exec(pathname ?? '')?.[1];
    const isDashboard = pathname === '/';
    if (!isDashboard && !sheetId) return;

    let stopped = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clear = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = (immediate = false) => {
      clear();
      if (stopped) return;
      // Скрытая вкладка не опрашивает; возврат видимости запустит заново.
      if (document.visibilityState === 'hidden') return;
      timer = setTimeout(
        () => void tick(),
        immediate ? 0 : pollDelay(attempt, Math.random()),
      );
    };

    const tick = async () => {
      timer = null;
      if (stopped || document.visibilityState === 'hidden') return;
      const result = isDashboard
        ? await refreshCharacters('poll')
        : sheetId
          ? await refreshCharacter(sheetId, 'poll')
          : 'skipped';
      if (stopped) return;
      if (result === 'unauthorized') {
        stopped = true;
        return;
      }
      if (result === 'error') {
        attempt = Math.min(attempt + 1, 8);
      } else if (result !== 'skipped') {
        attempt = 0;
      }
      schedule();
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        clear();
        return;
      }
      // Вернулись — проверяем сразу, не дожидаясь остатка интервала.
      attempt = 0;
      schedule(true);
    };

    document.addEventListener('visibilitychange', onVisibility);
    schedule();
    return () => {
      stopped = true;
      clear();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [pathname, user, ready, refreshCharacters, refreshCharacter]);

  return { refreshCharacters, refreshCharacter };
}
