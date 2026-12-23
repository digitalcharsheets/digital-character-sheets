// src/context/character-context.tsx
'use client';

import {
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';

import { SheetSaveRegistryProvider } from '@/components/sheets/sheet-save-registry';
import { useSheetView } from '@/hooks/use-sheet-view';
import { useToast } from '@/hooks/use-toast';
import { characterDeleteFailure } from '@/lib/character-delete-error';
import type { CharacterListMode } from '@/lib/characters/shared';
import type { CharacterChannelMessage } from '@/lib/freshness-channel';
import { logConsole } from '@/lib/log';
import {
  parsePendingCharacter,
  PENDING_CHARACTER_KEY,
  PENDING_UPDATE_KEY,
  type DraftCharacter,
} from '@/lib/pending-draft';
import { characterPath, currentPathname, loginPath } from '@/lib/routes';
import type { SaveQueue } from '@/lib/storage/client';
import type { Character } from '@/lib/types';
import {
  classifyRestoredEntry,
  clearUnsaved,
  mergeRestoredPatch,
  pickBaseValues,
  readUnsaved,
  removeUnsaved,
  type UnsavedEntry,
} from '@/lib/unsaved-store';

import { CharacterContext, type CompanionEngine } from './characters/context';
import {
  readSession,
  removeSession,
  type LoadedCharactersMode,
  type RemotePending,
} from './characters/internal';
import { useCharacterBootstrap } from './characters/use-character-bootstrap';
import { useCharacterFreshness } from './characters/use-character-freshness';
import { useSavePipeline } from './characters/use-save-pipeline';
import { useTranslation } from './language-context';
import { useLocalAuth } from './local-auth-context';

export {
  CharacterContext,
  useCharacterContext,
  type CharacterContextType,
  type CompanionEngine,
  type RefreshReason,
  type RefreshResult,
} from './characters/context';

export function CharacterProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const { user, isUserLoading, lastAuthKind, logout } = useLocalAuth();
  const { t, language } = useTranslation();
  const {
    isSmallScreen,
    isTabletScreen,
    isPhoneView,
    isCompactView,
    toggleCompactView,
  } = useSheetView();

  const [characters, setCharacters] = useState<Character[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<DraftCharacter | null>(null);
  /**
   * ─── LANDMARK: DASHBOARD SUMMARY MODE ─────────────────────────────────────
   * На дашборде список грузится лёгкими карточками (`?view=summary` с готовой
   * подписью `CardSummary`), а на листе/в массовом редакторе — полными
   * листами. Режим определяется маршрутом; пока он переключается, наружу
   * отдаётся пустой список и `isLoaded: false`, чтобы лист не открылся
   * обрывком, а карточки не рисовались из чужого режима.
   */
  const [loadedListMode, setLoadedListMode] =
    useState<LoadedCharactersMode>(null);
  const loadedListModeRef = useRef<LoadedCharactersMode>(null);
  useEffect(() => {
    loadedListModeRef.current = loadedListMode;
  }, [loadedListMode]);

  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [hideNotes, setHideNotes] = useState(false);
  const [editMode, setEditMode] = useState(false);

  // Режим правки не запоминается между визитами: уход с листа/переход на
  // другой экран возвращает просмотр. Черновики при этом сбрасываются вместе
  // с размонтированием листа.
  useEffect(() => {
    setEditMode(false);
  }, [pathname]);

  // Refs — чтобы колбэки оставались стабильными и не пересоздавали эффекты
  // в дочерних компонентах на каждый рендер.
  const charactersRef = useRef<Character[]>([]);
  const saveQueueRef = useRef<SaveQueue<Character> | null>(null);
  const userRef = useRef(user);
  const hasUnsavedChangesRef = useRef(hasUnsavedChanges);
  /**
   * LANDMARK: CHARACTERS_REFRESH_STATE
   * Когда список персонажей грузился последний раз. Нужно, чтобы «освежение»
   * на дашборде (возврат фокуса, возврат с листа) не дублировало загрузку,
   * которую только что сделал bootstrap, и не плодило параллельные GET.
   */
  const lastCharactersLoadRef = useRef(0);
  /**
   * LANDMARK: CHARACTERS_FRESHNESS_REFS
   * `ETag` последнего ответа для условных GET, отложенная чужая правка и
   * канал вкладок. Отложенная применяется после сохранения своих изменений
   * и опустевшей очереди; баннер при этом не показывается.
   */
  const listEtagRef = useRef<string | null>(null);
  const characterEtagsRef = useRef<Map<string, string>>(new Map());
  const remotePendingRef = useRef<RemotePending | null>(null);
  const applyDeferredRef = useRef<() => void>(() => undefined);
  const channelRef = useRef<BroadcastChannel | null>(null);
  // Значение не читается: состояние нужно, чтобы провайдер перерисовался
  // и индикатор пересчитал `hasPendingSaves()`.
  const [, setPendingSaves] = useState(false);
  const [restoredPatches, setRestoredPatches] = useState<UnsavedEntry[]>([]);
  const previousUidRef = useRef<string | null>(null);

  const companionEngineRef = useRef<CompanionEngine | null>(null);
  const registerCompanionEngine = useCallback(
    (engine: CompanionEngine | null) => {
      companionEngineRef.current = engine;
    },
    [],
  );

  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    hasUnsavedChangesRef.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);

  const listMode: CharacterListMode = useMemo(() => {
    if (pathname === '/') return 'summary';
    if (pathname.startsWith('/character/') || pathname === '/stats-editor') {
      return 'full';
    }
    // Остальные страницы список листов не рисуют: не перезагружаем его без
    // нужды, сохраняя уже загруженный режим (по умолчанию — лёгкие карточки).
    return loadedListMode === 'full' ? 'full' : 'summary';
  }, [pathname, loadedListMode]);
  const charactersMode: CharacterListMode | null =
    loadedListMode === 'summary' || loadedListMode === 'full'
      ? loadedListMode
      : null;
  const ready =
    isLoaded &&
    (user ? loadedListMode === listMode : loadedListMode === 'guest');
  const visibleCharacters = useMemo(
    () =>
      loadedListMode === 'guest' ||
      (user !== null && loadedListMode === listMode)
        ? characters
        : [],
    [characters, loadedListMode, listMode, user],
  );

  // Единая точка изменения списка: ref обновляется синхронно, поэтому
  // следующие вызовы в том же тике видят актуальные данные.
  const applyCharacters = useCallback(
    (updater: (prev: Character[]) => Character[]) => {
      const next = updater(charactersRef.current);
      charactersRef.current = next;
      setCharacters(next);
    },
    [],
  );

  /** Сообщить другим окнам, что данные изменились. Нет канала — тихо. */
  const notifyChannel = useCallback((message: CharacterChannelMessage) => {
    try {
      channelRef.current?.postMessage(message);
    } catch {
      /* канал уже закрыт (размонтирование) */
    }
  }, []);

  const reorderCharacters = useCallback(
    async (order: string[]) => {
      const previous = charactersRef.current;
      const byId = new Map(previous.map((char) => [char.id, char]));
      const next: Character[] = [];
      for (const id of order) {
        const char = byId.get(id);
        if (!char) continue;
        next.push(char);
        byId.delete(id);
      }
      // Страховка: карточка, которой не было в присланном порядке (новая из
      // другой вкладки), не теряется, а остаётся в конце.
      for (const char of previous) if (byId.has(char.id)) next.push(char);

      applyCharacters(() => next);
      try {
        const response = await fetch('/api/characters/order', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order: next.map((char) => char.id) }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        notifyChannel({ type: 'list' });
        return true;
      } catch {
        applyCharacters(() => previous);
        return false;
      }
    },
    [applyCharacters, notifyChannel],
  );

  const { enqueueSave, hasPendingSaves, flushSaves, retryPendingSaves } =
    useSavePipeline({
      charactersRef,
      userRef,
      saveQueueRef,
      applyDeferredRef,
      hasUnsavedChangesRef,
      applyCharacters,
      notifyChannel,
      toast,
      t,
      setPendingSaves,
    });

  /**
   * Восстановление патчей с прошлой сессии. Сверяемся с сервером, а не с
   * локальным снимком: если правка уже там — запись тихо удаляется; если
   * версия совпала — досылаем обычной очередью; если сервер ушёл вперёд —
   * оставляем выбор «Применить/Отбросить» (один баннер, один UX с 409).
   */
  const restoreUnsavedPatches = useCallback(
    (uid: string, loaded: Character[]) => {
      const entries = readUnsaved(uid);
      if (entries.length === 0) return;
      const resend: UnsavedEntry[] = [];
      const conflicts: UnsavedEntry[] = [];
      for (const entry of entries) {
        const character = loaded.find((item) => item.id === entry.id);
        const decision = classifyRestoredEntry(entry, character);
        if (decision === 'applied') removeUnsaved(uid, entry.id);
        else if (decision === 'resend') resend.push(entry);
        else conflicts.push(entry);
      }
      for (const entry of resend) {
        // Показываем правку сразу: очередь отправит её и обновит rev.
        applyCharacters((prev) =>
          prev.map((item) =>
            item.id === entry.id
              ? ({ ...item, ...entry.data } as Character)
              : item,
          ),
        );
        enqueueSave(entry.id, entry.data as Partial<Character>, entry.base);
      }
      if (conflicts.length > 0) setRestoredPatches(conflicts);
    },
    [enqueueSave, applyCharacters],
  );

  useCharacterBootstrap({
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
    listMode,
    setLoadedMode: setLoadedListMode,
  });

  const { refreshCharacters, refreshCharacter } = useCharacterFreshness({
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
  });

  /**
   * Смена языка при уже загруженном summary-списке: подпись карточки
   * локализована на сервере, поэтому её нужно перечитать (ETag учитывает
   * язык и вернёт 200, а не 304). Полный список от языка не зависит.
   */
  const summaryLanguageRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user || charactersMode !== 'summary') {
      summaryLanguageRef.current = null;
      return;
    }
    if (summaryLanguageRef.current === null) {
      summaryLanguageRef.current = language;
      return;
    }
    if (summaryLanguageRef.current === language) return;
    summaryLanguageRef.current = language;
    void refreshCharacters('language');
  }, [language, user, charactersMode, refreshCharacters]);

  const quotaToast = useCallback(
    async (res: Response): Promise<boolean> => {
      if (res.status !== 409) return false;
      const body = await res.json().catch(() => null);
      const key =
        body?.limit === 'sheets'
          ? 'common.quotaExceededSheets'
          : 'common.quotaExceededBytes';
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t(key),
      });
      return true;
    },
    [toast, t],
  );

  const addCharacter = useCallback(
    async (characterData: Omit<Character, 'id' | 'userId'>) => {
      if (!user) {
        if (typeof window !== 'undefined') {
          sessionStorage.setItem(
            PENDING_CHARACTER_KEY,
            JSON.stringify(characterData),
          );
          router.push(loginPath(currentPathname()));
        }
        return undefined;
      }
      try {
        const res = await fetch('/api/characters', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(characterData),
        });
        if (!res.ok) {
          if (await quotaToast(res)) return undefined;
          throw new Error(`Failed to create character: HTTP ${res.status}`);
        }
        const newCharacter: Character = await res.json();
        applyCharacters((prev) => [...prev, newCharacter]);
        notifyChannel({ type: 'list' });
        return newCharacter;
      } catch (error) {
        logConsole(
          'error',
          'client.character.create.failed',
          'Failed to create character:',
          error,
        );
        toast({
          variant: 'destructive',
          title: t('common.error'),
          description: t('io.failedToCreateCharacter'),
        });
        return undefined;
      }
    },
    [user, toast, t, router, applyCharacters, quotaToast, notifyChannel],
  );

  const updateCharacter = useCallback(
    (id: string, data: Partial<Character>) => {
      // LANDMARK: DEMO_UNREGISTERED_SAVE
      // Гость правит демо-лист локально; после входа его сохранение не должно
      // потеряться, поэтому черновик ждёт в sessionStorage до регистрации.
      if (!user) {
        if (typeof window !== 'undefined') {
          sessionStorage.setItem(
            PENDING_UPDATE_KEY,
            JSON.stringify({ id, data }),
          );
          router.push(loginPath(currentPathname()));
        }
        return;
      }

      // Вложенные существа (спутники) открываются виртуальным id; что это
      // за сущность и как её обновлять — знает плагин.
      if (id.startsWith('companion-')) {
        const owner = charactersRef.current.find((char) =>
          Boolean(companionEngineRef.current?.findEmbedded?.(char, id)),
        );
        if (!owner) return;
        const updated = companionEngineRef.current?.updateEmbedded?.(
          owner,
          id,
          data as Readonly<Record<string, unknown>>,
        );
        if (!updated) return;
        const base = pickBaseValues(owner, Object.keys(updated.patch));
        applyCharacters((prev) =>
          prev.map((char) => (char.id === owner.id ? updated.character : char)),
        );
        // Побочный эффект вынесен из state-апдейтера: он выполняется ровно
        // один раз и не дублируется в StrictMode.
        enqueueSave(owner.id, updated.patch, base);
        return;
      }

      // Листа нет в аккаунте (например, демо-лист на /demo): писать некуда.
      // Без этой проверки PUT уходил на несуществующий id → 404 и тост
      // «не сохранено», хотя пользователь правил демо-превью.
      if (!charactersRef.current.some((c) => c.id === id)) return;

      const current = charactersRef.current.find((c) => c.id === id);
      const base = current
        ? pickBaseValues(current, Object.keys(data))
        : undefined;
      applyCharacters((prev) =>
        prev.map((c) => (c.id === id ? ({ ...c, ...data } as Character) : c)),
      );
      enqueueSave(id, data, base);
    },
    [user, router, applyCharacters, enqueueSave],
  );

  /**
   * Создать персонажа из гостевого черновика (кнопка на плашке дашборда).
   * Черновик при этом снимается: он превращается в обычный лист аккаунта.
   */
  const createPendingDraft = useCallback(async () => {
    const draft = parsePendingCharacter(readSession(PENDING_CHARACTER_KEY));
    if (!user || !draft) {
      setPendingDraft(null);
      return;
    }
    try {
      const res = await fetch('/api/characters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      if (!res.ok) {
        if (await quotaToast(res)) return;
        throw new Error(`Failed to create character: HTTP ${res.status}`);
      }
      const newCharacter: Character = await res.json();
      removeSession(PENDING_CHARACTER_KEY);
      setPendingDraft(null);
      applyCharacters((prev) => [...prev, newCharacter]);
      notifyChannel({ type: 'list' });
      const needsSetup = !user.hasRecoveryPhrase ? '?setup_phrase=true' : '';
      router.push(`${characterPath(newCharacter.id)}${needsSetup}`);
    } catch (error) {
      logConsole(
        'error',
        'client.character.create_pending.failed',
        'Failed to create pending character:',
        error,
      );
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('io.failedToCreateCharacter'),
      });
    }
  }, [user, applyCharacters, router, toast, t, quotaToast, notifyChannel]);

  const discardPendingDraft = useCallback(() => {
    removeSession(PENDING_CHARACTER_KEY);
    setPendingDraft(null);
  }, []);

  const archiveCharacter = useCallback(
    (id: string) => {
      if (!user) return;
      const characterToArchive = charactersRef.current.find((c) => c.id === id);
      applyCharacters((prev) => prev.filter((c) => c.id !== id));
      fetch(`/api/characters/${encodeURIComponent(id)}/archive`, {
        method: 'POST',
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`archive_failed_${res.status}`);
          notifyChannel({ type: 'list' });
          if (characterToArchive) {
            toast({
              title: t('common.characterArchived'),
              description: t('common.characterArchivedDesc'),
            });
          }
        })
        .catch((err) => {
          logConsole(
            'error',
            'client.character.archive.failed',
            'Failed to archive character:',
            err,
          );
          toast({
            variant: 'destructive',
            title: t('common.error'),
            description: t('common.archiveFailed'),
          });
          // Оптимистичное удаление могло быть ошибкой: возвращаем список с
          // сервера, иначе карточка исчезнет до перезагрузки.
          void refreshCharacters('retry');
        });
    },
    [user, applyCharacters, toast, t, refreshCharacters, notifyChannel],
  );

  const deleteCharacter = useCallback(
    (id: string) => {
      if (!user) return;
      const index = charactersRef.current.findIndex((char) => char.id === id);
      const characterToDelete = charactersRef.current[index];
      if (!characterToDelete) return;
      // Карточка исчезает сразу: ответ может идти секунды. Ошибку откатываем
      // в исходную позицию — иначе polling вернёт карточку («воскресение») без
      // объяснения, почему она пропала.
      applyCharacters((prev) => prev.filter((char) => char.id !== id));

      /** Вернуть карточку на прежнее место, если список успел измениться. */
      const restore = () => {
        applyCharacters((prev) => {
          if (prev.some((char) => char.id === id)) return prev;
          const next = [...prev];
          next.splice(Math.min(index, next.length), 0, characterToDelete);
          return next;
        });
      };

      void (async () => {
        try {
          const res = await fetch(`/api/characters/${encodeURIComponent(id)}`, {
            method: 'DELETE',
          });
          if (res.ok) {
            notifyChannel({ type: 'list' });
            toast({
              title: t('common.characterDeleted'),
              description: `${characterToDelete.name} ${t('common.characterDeletedDesc')}`,
            });
            return;
          }

          const body = (await res.json().catch(() => null)) as {
            reason?: string;
          } | null;
          const failure = characterDeleteFailure(res.status, body?.reason);

          // 404: листа на сервере уже нет — удаление фактически состоялось, но
          // не этим действием, поэтому успех не пишем и список перечитываем.
          if (failure.kind === 'gone') {
            notifyChannel({ type: 'list' });
            void refreshCharacters('retry');
            return;
          }

          if (failure.kind === 'session') {
            // Как в bootstrap: сессия недействительна — выходим и уводим на
            // вход, иначе каждое действие будет падать тем же 401.
            toast({
              variant: 'destructive',
              title: t('common.error'),
              description: t('common.sessionExpired'),
            });
            logout();
            router.push(loginPath(currentPathname()));
            return;
          }

          restore();
          // Сверяемся с сервером: он — источник истины о том, что удалено.
          void refreshCharacters('retry');
          toast({
            variant: 'destructive',
            title: t('common.error'),
            description: t(failure.messageKey),
          });
        } catch (error) {
          logConsole(
            'error',
            'client.character.delete.failed',
            'Failed to delete character:',
            error,
          );
          restore();
          void refreshCharacters('retry');
          toast({
            variant: 'destructive',
            title: t('common.error'),
            description: t('common.trashFailed'),
          });
        }
      })();
    },
    [
      user,
      applyCharacters,
      toast,
      t,
      refreshCharacters,
      notifyChannel,
      logout,
      router,
    ],
  );

  /**
   * Повторная загрузка после ошибки: сбрасывает экран ошибки и делает
   * принудительный GET (минуя окно дедупликации). Ошибка снова включит
   * экран, успех — вернёт список.
   */
  const retryCharacters = useCallback(async () => {
    setLoadError(false);
    await refreshCharacters('retry');
  }, [refreshCharacters]);

  /**
   * Снять/поставить флаг «есть несохранённое». При снятии сразу пробуем
   * применить отложенное чужое обновление: форма могла закрыться без
   * отдельного сохранения.
   */
  const setHasUnsavedChangesNow = useCallback((value: boolean) => {
    hasUnsavedChangesRef.current = value;
    setHasUnsavedChanges(value);
    if (!value) applyDeferredRef.current();
  }, []);

  const getCharacter = useCallback(
    (id: string) => {
      if (id.startsWith('companion-')) {
        for (const char of visibleCharacters) {
          const embedded = companionEngineRef.current?.findEmbedded?.(char, id);
          if (embedded) return { ...char, ...embedded } as any;
        }
        return undefined;
      }
      return visibleCharacters.find((c) => c.id === id);
    },
    [visibleCharacters],
  );

  const applyRestoredPatches = useCallback(() => {
    const uid = userRef.current?.uid;
    if (!uid) return;
    let skippedFields = 0;
    for (const entry of restoredPatches) {
      // Запись с прошлой сессии могла нести не только правки пользователя,
      // но и устаревшие «попутные» поля. Применяем её поверх текущего листа
      // по полям: то, что сервер уже изменил, остаётся серверным.
      const current = charactersRef.current.find(
        (item) => item.id === entry.id,
      );
      removeUnsaved(uid, entry.id);
      if (!current) continue;
      const merged = mergeRestoredPatch(entry, current);
      skippedFields += merged.skipped.length;
      const keys = Object.keys(merged.data);
      if (keys.length === 0) continue;
      const base = pickBaseValues(current, keys);
      // Показываем только применённые правки: пропущенные поля остаются как
      // на сервере, и лист не мигает устаревшими значениями.
      applyCharacters((prev) =>
        prev.map((item) =>
          item.id === entry.id
            ? ({ ...item, ...merged.data } as Character)
            : item,
        ),
      );
      enqueueSave(entry.id, merged.data as Partial<Character>, base);
    }
    setRestoredPatches([]);
    if (skippedFields > 0) {
      toast({ title: t('common.unsavedPartialApply') });
    }
  }, [restoredPatches, enqueueSave, applyCharacters, charactersRef, toast, t]);

  const discardRestoredPatches = useCallback(() => {
    const uid = userRef.current?.uid;
    if (uid) {
      for (const entry of restoredPatches) removeUnsaved(uid, entry.id);
    }
    setRestoredPatches([]);
  }, [restoredPatches]);

  // Смена аккаунта/выход: ключ неудачных патчей принадлежит прошлому uid.
  // Очередь перед выходом досылает меню профиля; здесь только очистка.
  useEffect(() => {
    const uid = user?.uid ?? null;
    const previous = previousUidRef.current;
    if (previous && previous !== uid) {
      clearUnsaved(previous);
      setRestoredPatches([]);
    }
    previousUidRef.current = uid;
  }, [user?.uid]);

  const value = {
    characters: visibleCharacters,
    reorderCharacters,
    getCharacter,
    registerCompanionEngine,
    addCharacter,
    updateCharacter,
    deleteCharacter,
    archiveCharacter,
    pendingDraft,
    createPendingDraft,
    discardPendingDraft,
    isLoaded,
    loadError,
    retryCharacters,
    toast,
    isCompactView,
    isPhoneView,
    isSmallScreen,
    isTabletScreen,
    toggleCompactView,
    hasUnsavedChanges,
    refreshCharacters,
    refreshCharacter,
    hideNotes,
    setHideNotes,
    editMode,
    setEditMode,
    readOnly: false,
    flushSaves,
    hasPendingSaves,
    retryPendingSaves,
    restoredPatchCount: restoredPatches.length,
    applyRestoredPatches,
    discardRestoredPatches,
  };

  return (
    <CharacterContext.Provider value={value}>
      <SheetSaveRegistryProvider onDirtyChange={setHasUnsavedChangesNow}>
        {children}
      </SheetSaveRegistryProvider>
    </CharacterContext.Provider>
  );
}
