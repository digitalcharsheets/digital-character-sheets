// src/context/characters/use-character-bootstrap.ts
'use client';

import {
  useEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import type { useRouter } from 'next/navigation';

import type { LastAuthKind } from '@/context/local-auth-context';
import type { LocalUser } from '@/lib/local-storage';
import { logConsole } from '@/lib/log';
import {
  parsePendingCharacter,
  PENDING_CHARACTER_KEY,
  PENDING_UPDATE_KEY,
  resolvePendingUpdate,
  type DraftCharacter,
} from '@/lib/pending-draft';
import { characterPath, currentPathname, loginPath } from '@/lib/routes';
import type { Character } from '@/lib/types';

import {
  CHARACTERS_LOAD_TIMEOUT_MS,
  createFetchTimeout,
  readSession,
  removeSession,
  type ApplyCharacters,
  type RemotePending,
} from './internal';

interface CharacterBootstrapDeps {
  user: LocalUser | null;
  isUserLoading: boolean;
  lastAuthKind: LastAuthKind | null;
  router: ReturnType<typeof useRouter>;
  logout: () => void;
  applyCharacters: ApplyCharacters;
  enqueueSave: (id: string, data: Partial<Character>) => void;
  restoreUnsavedPatches: (uid: string, loaded: Character[]) => void;
  setPendingDraft: Dispatch<SetStateAction<DraftCharacter | null>>;
  setLoadError: Dispatch<SetStateAction<boolean>>;
  setIsLoaded: Dispatch<SetStateAction<boolean>>;
  listEtagRef: RefObject<string | null>;
  characterEtagsRef: RefObject<Map<string, string>>;
  remotePendingRef: RefObject<RemotePending | null>;
  lastCharactersLoadRef: RefObject<number>;
}

export function useCharacterBootstrap({
  user,
  isUserLoading,
  lastAuthKind,
  router,
  logout,
  applyCharacters,
  enqueueSave,
  restoreUnsavedPatches,
  setPendingDraft,
  setLoadError,
  setIsLoaded,
  listEtagRef,
  characterEtagsRef,
  remotePendingRef,
  lastCharactersLoadRef,
}: CharacterBootstrapDeps) {
  /** Чей ETag сохранён: после смены аккаунта условные запросы сбрасываются. */
  const etagOwnerRef = useRef<string | null>(null);
  // Защита от повторного POST черновика при перезапуске эффекта
  // (например, после установки recovery-фразы меняется объект user).
  const creatingPendingRef = useRef(false);

  /**
   * ─── LANDMARK: LOGIN BOOTSTRAP ────────────────────────────────────────────
   * После авторизации листы аккаунта грузятся ВСЕГДА: ветка с отложенным
   * персонажем не должна заменять загрузку списка, иначе после входа в
   * существующий аккаунт в состоянии останется только что созданный персонаж,
   * а остальные исчезнут до перезагрузки.
   *
   * Черновик гостя (`pending_character`) создаётся автоматически только при
   * РЕГИСТРАЦИИ нового аккаунта — там ему и место. При входе в существующий он
   * остаётся черновиком: дашборд показывает плашку, персонаж появляется по
   * кнопке `createPendingDraft`.
   *
   * `pending_update` (правка демо-листа) применяется только к листу, который
   * реально вернул сервер, и ключ снимается всегда: иначе правка применится к
   * чужому id или «всплывёт» позже и уйдёт PUT'ом в 404.
   */
  useEffect(() => {
    if (isUserLoading) return;

    if (!user) {
      applyCharacters(() => []);
      listEtagRef.current = null;
      characterEtagsRef.current.clear();
      etagOwnerRef.current = null;
      remotePendingRef.current = null;
      setPendingDraft(null);
      // После выхода черновик может появиться заново (новая гостевая сессия) —
      // защита от повторного POST не должна переживать logout.
      creatingPendingRef.current = false;
      setLoadError(false);
      setIsLoaded(true);
      return;
    }

    // ETag относится к аккаунту: при смене uid условные запросы негодны.
    if (etagOwnerRef.current !== user.uid) {
      listEtagRef.current = null;
      characterEtagsRef.current.clear();
      etagOwnerRef.current = user.uid;
    }

    const pendingUpdateRaw = readSession(PENDING_UPDATE_KEY);
    const draft = parsePendingCharacter(readSession(PENDING_CHARACTER_KEY));

    /** Плашка показывается по актуальному содержимому sessionStorage. */
    const refreshPendingDraft = () => {
      setPendingDraft(
        parsePendingCharacter(readSession(PENDING_CHARACTER_KEY)),
      );
    };

    /** Правка из гостевого контекста — только поверх существующего листа. */
    const applyPendingUpdate = (loaded: Character[]) => {
      if (!pendingUpdateRaw) return;
      // Снимаем ключ даже если применять некуда: иначе правка «всплывёт»
      // на следующем входе/перезагрузке.
      removeSession(PENDING_UPDATE_KEY);
      const update = resolvePendingUpdate(pendingUpdateRaw, loaded);
      if (!update) return;
      applyCharacters((prev) =>
        prev.map((c) =>
          c.id === update.id ? ({ ...c, ...update.data } as Character) : c,
        ),
      );
      // Через очередь, а не напрямую: сохраняется порядок __seq и ретраи.
      enqueueSave(update.id, update.data);
    };

    const loadCharacters = () => {
      setIsLoaded(false);
      setLoadError(false);
      const timeout = createFetchTimeout(CHARACTERS_LOAD_TIMEOUT_MS);
      fetch('/api/characters', {
        cache: 'no-store',
        signal: timeout.signal,
      })
        .then((res) => {
          if (res.status === 401) {
            // На /share/* сессии нет по определению: это публичная страница,
            // и просроченный localStorage-снимок не должен уводить на /login.
            if (
              typeof window !== 'undefined' &&
              window.location.pathname.startsWith('/share/')
            ) {
              return null;
            }
            // Сессия истекла или отозвана — локальный профиль недействителен.
            logout();
            router.push(loginPath(currentPathname()));
            return null;
          }
          if (!res.ok) {
            // 500/503 не должны выглядеть как «пустой список»: дашборд
            // покажет экран ошибки с повтором.
            throw new Error(`HTTP ${res.status}`);
          }
          listEtagRef.current = res.headers.get('etag');
          return res.json();
        })
        .then((data) => {
          if (!data) {
            setIsLoaded(true);
            lastCharactersLoadRef.current = Date.now();
            return;
          }
          applyCharacters(() => data);
          setIsLoaded(true);
          lastCharactersLoadRef.current = Date.now();
          refreshPendingDraft();
          applyPendingUpdate(data as Character[]);
          restoreUnsavedPatches(user.uid, data as Character[]);
        })
        .catch((err) => {
          logConsole(
            'error',
            'client.characters.load.failed',
            'Failed to load characters:',
            err,
          );
          setLoadError(true);
          setIsLoaded(true);
          lastCharactersLoadRef.current = Date.now();
        })
        .finally(() => {
          timeout.clear();
        });
    };

    if (draft && lastAuthKind === 'register') {
      // Один POST на открытие страницы: эффект может перезапуститься
      // (например, после установки recovery-фразы меняется объект user).
      if (!creatingPendingRef.current) {
        creatingPendingRef.current = true;
        fetch('/api/characters', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(draft),
        })
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
          })
          .then((newCharacter: Character) => {
            removeSession(PENDING_CHARACTER_KEY);
            refreshPendingDraft();
            // Дашборд уже не должен показывать пустой список, пока грузится
            // ответ: карточка появляется до перехода на лист.
            applyCharacters((prev) => [...prev, newCharacter]);
            const needsSetup = !user.hasRecoveryPhrase
              ? '?setup_phrase=true'
              : '';
            router.push(`${characterPath(newCharacter.id)}${needsSetup}`);
            // Список аккаунта всё равно грузим: дашборд не должен врать.
            loadCharacters();
          })
          .catch((err) => {
            logConsole(
              'error',
              'client.character.create_pending.failed',
              'Failed to create pending character:',
              err,
            );
            // Черновик не теряем: он остался в sessionStorage и покажется
            // плашкой на дашборде.
            creatingPendingRef.current = false;
            refreshPendingDraft();
            loadCharacters();
          });
      }
      return;
    }

    // Вход в существующий аккаунт (или просто открытие вкладки с сессией):
    // черновик не создаём, только показываем плашкой.
    if (!draft) creatingPendingRef.current = false;
    setPendingDraft(draft);
    loadCharacters();
  }, [
    user,
    isUserLoading,
    lastAuthKind,
    applyCharacters,
    enqueueSave,
    restoreUnsavedPatches,
    router,
    logout,
    characterEtagsRef,
    lastCharactersLoadRef,
    listEtagRef,
    remotePendingRef,
    setIsLoaded,
    setLoadError,
    setPendingDraft,
  ]);
}
