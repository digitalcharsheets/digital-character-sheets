// src/context/character-context.tsx
'use client';

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';

import { ToastAction } from '@/components/ui/toast';
import type { AnyGameModule } from '@/games/registry-meta';
import { useSheetView } from '@/hooks/use-sheet-view';
import { useToast } from '@/hooks/use-toast';
import { characterDeleteFailure } from '@/lib/character-delete-error';
import {
  ifMatchHeaders,
  ifNoneMatchHeaders,
  mergeServerCharacters,
  shouldApplyServerCharacter,
} from '@/lib/character-freshness';
import { readCharacterRevision } from '@/lib/character-revision';
import { emitCharacterSaveResult } from '@/lib/character-save-events';
import {
  CHARACTERS_CHANNEL,
  parseCharacterChannelMessage,
  type CharacterChannelMessage,
} from '@/lib/freshness-channel';
import { pollDelay } from '@/lib/freshness-poll';
import {
  parsePendingCharacter,
  PENDING_CHARACTER_KEY,
  PENDING_UPDATE_KEY,
  resolvePendingUpdate,
  type DraftCharacter,
} from '@/lib/pending-draft';
import { characterPath, currentPathname, loginPath } from '@/lib/routes';
import {
  createSaveQueue,
  type SaveMeta,
  type SaveQueue,
} from '@/lib/save-queue';
import type { SharePermissions } from '@/lib/share-permissions';
import { Character } from '@/lib/types';
import {
  appendUnsaved,
  classifyRestoredEntry,
  clearUnsaved,
  readUnsaved,
  removeUnsaved,
  type UnsavedEntry,
} from '@/lib/unsaved-store';

import { useTranslation } from './language-context';
import { useLocalAuth } from './local-auth-context';

export type RefreshReason =
  'bootstrap' | 'dashboard' | 'focus' | 'cross-tab' | 'retry' | 'poll';

/**
 * Чем закончилось перечитывание. Нужен опросу: `error` включает backoff,
 * `not-modified`/`ok` его сбрасывают, `skipped` (грязная форма, очередь,
 * уже идущий запрос) не считается ошибкой, `unauthorized` останавливает опрос.
 */
export type RefreshResult =
  'ok' | 'not-modified' | 'missing' | 'error' | 'skipped' | 'unauthorized';

export interface CharacterContextType {
  characters: Character[];
  getCharacter: (id: string) => Character | undefined;
  addCharacter: (
    character: Omit<Character, 'id' | 'userId'>,
  ) => Promise<Character | undefined>;
  updateCharacter: (id: string, data: Partial<Character>) => void;
  deleteCharacter: (id: string) => void;
  /** Убрать лист с главной в архив; при ошибке список перечитывается. */
  archiveCharacter: (id: string) => void;
  /**
   * Переставить карточки (drag-and-drop). Порядок меняется сразу, `PUT
   * /api/characters/order` уходит в фон; при ошибке список возвращается как
   * было. Возвращает `false`, если сохранить не удалось.
   */
  reorderCharacters: (order: string[]) => Promise<boolean>;
  /**
   * Черновик персонажа, который гость соберёт до входа. При входе в
   * существующий аккаунт он НЕ создаётся сам — дашборд показывает плашку,
   * а персонаж появляется по кнопке `createPendingDraft`.
   */
  pendingDraft: DraftCharacter | null;
  createPendingDraft: () => Promise<void>;
  discardPendingDraft: () => void;
  isLoaded: boolean;
  /** Загрузка списка не удалась (сеть/5xx): дашборд показывает «Повторить». */
  loadError: boolean;
  /** Повторить загрузку списка после ошибки. */
  retryCharacters: () => Promise<void>;
  toast: (options: {
    title: string;
    description: string;
    variant?: 'default' | 'destructive' | null | undefined;
  }) => void;
  /**
   * Компактная раскладка: одна колонка, панели друг под другом. На телефоне
   * включена всегда, на планшете и десктопе — по кнопке в шапке. Секции не
   * прячет и рейл не рисует — за это отвечает `isPhoneView`.
   */
  isCompactView: boolean;
  /** Телефонная подача листа: рейл секций и одна секция на экран. */
  isPhoneView: boolean;
  isSmallScreen: boolean;
  isTabletScreen: boolean;
  toggleCompactView: () => void;
  hasUnsavedChanges: boolean;
  setHasUnsavedChanges: (val: boolean) => void;
  /**
   * Перечитать список персонажей с сервера (дашборд делает это при возврате
   * на страницу и при возврате фокуса в окно). Пропускает обновление, если
   * есть несохранённые правки или очередь сохранений.
   */
  refreshCharacters: (reason?: RefreshReason) => Promise<RefreshResult>;
  /**
   * Перечитать один лист с сервера: `ETag`/`304` и замена только этого листа.
   * `404` убирает лист из состояния (страница покажет «не найден»).
   * Возврат фокуса/видимости и bfcache на странице листа вызывают её сами;
   * встроенные спутники не перечитываются.
   */
  refreshCharacter: (
    id: string,
    reason?: RefreshReason,
  ) => Promise<RefreshResult>;
  hideNotes: boolean;
  setHideNotes: (val: boolean) => void;
  showEditButtons: boolean;
  setShowEditButtons: (val: boolean) => void;
  /**
   * Только просмотр: гостевая ссылка. Отличается от `showEditButtons: false`
   * тем, что даже «всегда доступные» поля заметок и переключатели данных
   * должны быть закрыты.
   */
  readOnly: boolean;
  /**
   * Гостевой доступ: какие необязательные разделы владелец разрешил
   * показывать. `undefined` — обычный лист владельца, ограничений шаринга
   * нет. Секции плагинов используют это, чтобы не рисовать закрытые кнопки
   * (предыстория, журнал заданий), даже если данные уже вырезаны на сервере.
   */
  shareAccess?: SharePermissions;
  /**
   * Дождаться сохранения того, что уже в очереди. Нужно перед действиями,
   * которые читают лист с сервера (создание гостевой ссылки, переход в
   * историю): иначе они увидят версию до последней правки.
   */
  flushSaves: () => Promise<void>;
  /** Есть ли в очереди несохранённое или окончательно неудачное сохранение. */
  hasPendingSaves: (id?: string) => boolean;
  /** Повторить окончательно неудачные сохранения (кнопка индикатора/тоста). */
  retryPendingSaves: () => void;
  /** Сколько патчей с прошлой сессии ждёт выбора «Применить/Отбросить». */
  restoredPatchCount: number;
  applyRestoredPatches: () => void;
  discardRestoredPatches: () => void;
}

export const CharacterContext = createContext<CharacterContextType | undefined>(
  undefined,
);

/**
 * ─── LANDMARK: SAVE PIPELINE ────────────────────────────────────────────────
 * Все записи идут через очередь на персонажа. Без неё две быстрые правки
 * могли примениться в обратном порядке, а ошибка 4xx/5xx — потеряться.
 *   • параллельных PUT на один лист больше нет — только последовательные;
 *   • правки, пришедшие во время запроса, склеиваются в один батч (coalescing);
 *   • перед отправкой есть короткая пауза (SAVE_SETTLE_MS), чтобы «печатание»
 *     в поле превращалось в один запрос, а не в PUT на каждый символ;
 *   • ответ проверяется, 5xx/сеть ретраятся, при окончательной ошибке
 *     показывается тост и данные остаются в очереди до следующей правки;
 *   • на `beforeunload` несохранённое доотправляется через `keepalive`.
 * ────────────────────────────────────────────────────────────────────────────
 */
const SAVE_SETTLE_MS = 250;

/**
 * LANDMARK: CHARACTERS_LOAD_TIMEOUT
 * GET /api/characters не должен висеть вечно: при обрыве сети/зависшем
 * прокси промис никогда не завершится, и приложение навсегда останется на
 * индикаторе загрузки (`PageLoader`). Через 15 секунд показываем экран ошибки
 * с кнопкой «Повторить».
 */
const CHARACTERS_LOAD_TIMEOUT_MS = 15_000;

function createFetchTimeout(ms: number): {
  signal: AbortSignal;
  clear: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}
const SAVE_MAX_ATTEMPTS = 3;
const SAVE_RETRY_DELAY_MS = 5000;

/**
 * ─── LANDMARK: SAVE ORDERING ────────────────────────────────────────────────
 * `PAGE_ID` уникален для каждой загрузки страницы, а `seq` монотонно растёт
 * при каждой правке. Оба поля уходят в теле PUT (`__page`/`__seq`), и сервер
 * отбрасывает запись, если для этой же загрузки уже применена правка с
 * большим номером. Это закрывает гонку «keepalive при уходе со страницы
 * обогнал обычный PUT» — иначе на диске могло остаться СТАРОЕ значение.
 */
const PAGE_ID: string = (() => {
  try {
    const cryptoApi =
      typeof globalThis !== 'undefined'
        ? (globalThis.crypto as Crypto | undefined)
        : undefined;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function')
      return cryptoApi.randomUUID();
  } catch {
    // игнорируем — ниже детерминированный фолбэк
  }
  return `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
})();

/**
 * sessionStorage может быть недоступен (приватный режим, SSR) — тогда
 * черновик просто не читается и не пишется, но приложение не падает.
 */
function readSession(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function removeSession(key: string): void {
  try {
    if (typeof window !== 'undefined') sessionStorage.removeItem(key);
  } catch {
    // недоступное хранилище — нечего чистить
  }
}

export function CharacterProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const { user, isUserLoading, lastAuthKind, logout } = useLocalAuth();
  const { t } = useTranslation();
  const {
    isSmallScreen,
    isTabletScreen,
    isPhoneView,
    isCompactView,
    toggleCompactView,
  } = useSheetView();

  const [characters, setCharacters] = useState<Character[]>([]);
  /**
   * Движки плагинов грузятся лениво: провайдер не тянет схемы и derive всех
   * редакций в первый кадр. Версия нужна только как триггер перерисовки,
   * когда очередной движок догрузился (вложенные существа, спутники).
   */
  const [, setLoadedModulesVersion] = useState(0);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<DraftCharacter | null>(null);

  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [hideNotes, setHideNotes] = useState(false);
  const [showEditButtons, setShowEditButtons] = useState(true);

  // Refs — чтобы колбэки оставались стабильными и не пересоздавали эффекты
  // в дочерних компонентах на каждый рендер.
  const charactersRef = useRef<Character[]>([]);
  const saveQueueRef = useRef<SaveQueue<Character> | null>(null);
  const seqRef = useRef<Map<string, number>>(new Map());
  const userRef = useRef(user);
  const toastRef = useRef(toast);
  const tRef = useRef(t);
  const hasUnsavedChangesRef = useRef(hasUnsavedChanges);
  // Защита от повторного POST черновика при перезапуске эффекта
  // (например, после установки recovery-фразы меняется объект user).
  const creatingPendingRef = useRef(false);
  /**
   * LANDMARK: CHARACTERS_REFRESH_STATE
   * Когда список персонажей грузился последний раз и не идёт ли запрос
   * сейчас. Нужно, чтобы «освежение» на дашборде (возврат фокуса, возврат
   * с листа) не дублировало загрузку, которую только что сделал bootstrap,
   * и не плодило параллельные GET.
   */
  const lastCharactersLoadRef = useRef(0);
  const refreshInFlightRef = useRef(false);
  /**
   * LANDMARK: CHARACTERS_FRESHNESS_REFS
   * `ETag` последнего ответа для условных GET, отдельный in-flight на лист и
   * отложенная чужая правка. Отложенная применяется после сохранения своих
   * изменений и опустевшей очереди; баннер при этом не показывается.
   */
  const listEtagRef = useRef<string | null>(null);
  const characterEtagsRef = useRef<Map<string, string>>(new Map());
  const characterRefreshInFlightRef = useRef<Set<string>>(new Set());
  const characterLoadedAtRef = useRef<Map<string, number>>(new Map());
  /** Чей ETag сохранён: после смены аккаунта условные запросы сбрасываются. */
  const etagOwnerRef = useRef<string | null>(null);
  const remotePendingRef = useRef<
    { kind: 'list' } | { kind: 'character'; id: string } | null
  >(null);
  const applyDeferredRef = useRef<() => void>(() => undefined);
  const refreshCharactersRef = useRef<
    ((reason?: RefreshReason) => Promise<RefreshResult>) | null
  >(null);
  const refreshCharacterRef = useRef<
    ((id: string, reason?: RefreshReason) => Promise<RefreshResult>) | null
  >(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  // Значение не читается: состояние нужно, чтобы провайдер перерисовался
  // и индикатор пересчитал `hasPendingSaves()`.
  const [, setPendingSaves] = useState(false);
  const [restoredPatches, setRestoredPatches] = useState<UnsavedEntry[]>([]);
  const previousUidRef = useRef<string | null>(null);
  /** Листы, где двойной авто-повтор после `409` не помог: для текста тоста. */
  const revConflictRef = useRef<Set<string>>(new Set());

  /**
   * Движки плагинов грузятся **динамическим** импортом реестра: статический
   * импорт `registry-meta` в провайдере превращал ленивые чанки движков в
   * preload первого кадра (проверено на `/login`: 6 чанков движков ~225 KiB).
   * Теперь чанк реестра и движков появляется только когда в списке есть листы.
   */
  const pluginModulesRef = useRef<Map<string, AnyGameModule>>(new Map());

  const loadPluginModule = useCallback(
    async (id: string): Promise<AnyGameModule | undefined> => {
      const cached = pluginModulesRef.current.get(id);
      if (cached) return cached;
      try {
        const meta = await import('@/games/registry-meta');
        const gameModule = await meta.loadGameModule(id);
        pluginModulesRef.current.set(id, gameModule);
        setLoadedModulesVersion((version) => version + 1);
        return gameModule;
      } catch (error) {
        console.error(`[characters] не удалось загрузить движок ${id}:`, error);
        return undefined;
      }
    },
    [],
  );

  /** Ленивая догрузка движков для редакций из списка листов. */
  useEffect(() => {
    let cancelled = false;
    for (const id of new Set(
      characters
        .map((character) => character.systemId)
        .filter((id): id is NonNullable<typeof id> => Boolean(id)),
    )) {
      if (pluginModulesRef.current.has(id)) continue;
      void loadPluginModule(id).then(() => {
        if (!cancelled) setLoadedModulesVersion((version) => version + 1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [characters, loadPluginModule]);

  /**
   * Движок листа, если он уже загружен. Вложенные существа (спутники) без
   * движка недоступны до догрузки — эффект выше её запускает и перерисовывает
   * провайдер; повторный вызов после загрузки вернёт значение.
   */
  const moduleForCharacter = useCallback(
    (character: Character) => {
      if (!character.systemId) return undefined;
      const loaded = pluginModulesRef.current.get(character.systemId);
      if (loaded) return loaded;
      void loadPluginModule(character.systemId);
      return undefined;
    },
    [loadPluginModule],
  );

  useEffect(() => {
    userRef.current = user;
  }, [user]);
  useEffect(() => {
    toastRef.current = toast;
    tRef.current = t;
  }, [toast, t]);
  useEffect(() => {
    hasUnsavedChangesRef.current = hasUnsavedChanges;
  }, [hasUnsavedChanges]);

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

  /**
   * Сохранить неудачный патч листа на устройстве. Вызывается после
   * окончательной ошибки и на `pagehide` при непустой очереди; копия листа не
   * пишется — только патч, версия и метки записи.
   */
  const persistUnsaved = useCallback((id: string) => {
    const uid = userRef.current?.uid;
    if (!uid) return;
    const snapshot = saveQueueRef.current
      ?.snapshotAll()
      .find((item) => item.id === id);
    if (!snapshot) return;
    const local = charactersRef.current.find((item) => item.id === id);
    appendUnsaved(uid, {
      id,
      page: snapshot.meta?.page ?? PAGE_ID,
      seq: snapshot.meta?.seq ?? 0,
      data: snapshot.data as Record<string, unknown>,
      baseRev: local ? readCharacterRevision(local) : 0,
      savedAt: Date.now(),
    });
  }, []);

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
      if (!userRef.current) return 'skipped';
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
      const bypassDedupe = reason === 'dashboard' || reason === 'retry';
      if (!bypassDedupe && Date.now() - lastCharactersLoadRef.current < 300) {
        return 'skipped';
      }

      refreshInFlightRef.current = true;
      const timeout = createFetchTimeout(CHARACTERS_LOAD_TIMEOUT_MS);
      try {
        const res = await fetch('/api/characters', {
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
        listEtagRef.current = res.headers.get('etag');
        // Запоздавший GET не должен откатить уже показанную версию листа.
        applyCharacters((prev) => mergeServerCharacters(data, prev));
        setLoadError(false);
        lastCharactersLoadRef.current = Date.now();
        return 'ok';
      } catch (error) {
        console.error('Failed to refresh characters:', error);
        // Не прячем уже показанные листы из-за разового сбоя — экран ошибки
        // нужен только когда показать нечего.
        if (charactersRef.current.length === 0) setLoadError(true);
        return 'error';
      } finally {
        timeout.clear();
        refreshInFlightRef.current = false;
      }
    },
    [applyCharacters],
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
      if (!userRef.current) return 'skipped';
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
        console.error('Failed to refresh character:', error);
        return 'error';
      } finally {
        timeout.clear();
        characterRefreshInFlightRef.current.delete(id);
      }
    },
    [applyCharacters],
  );

  /** Монотонный номер правки внутри этой загрузки страницы. */
  const nextSeq = useCallback((id: string) => {
    const next = (seqRef.current.get(id) ?? 0) + 1;
    seqRef.current.set(id, next);
    return next;
  }, []);

  /**
   * Один PUT. Возвращает HTTP-статус или null при сетевой ошибке.
   *
   * `If-Match` — версия, на которой сделана правка. `409 rev_mismatch` — не
   * 5xx: берём текущий `rev` из ответа и один раз повторяем патч поверх новой
   * версии. Успешный ответ обновляет только `rev`: поля локальны, их могла
   * обогнать следующая правка из очереди.
   */
  const sendSave = useCallback(
    async (
      id: string,
      data: Partial<Character>,
      meta?: SaveMeta,
    ): Promise<number | null> => {
      const userId = userRef.current?.uid;
      if (!userId) return null;

      const attempt = async (): Promise<{
        status: number | null;
        conflict: boolean;
      }> => {
        const local = charactersRef.current.find((item) => item.id === id);
        try {
          const res = await fetch(`/api/characters/${id}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              ...ifMatchHeaders(
                typeof local?.rev === 'number' ? local.rev : undefined,
              ),
            },
            body: JSON.stringify({
              ...data,
              __page: PAGE_ID,
              __seq: meta?.seq,
            }),
          });
          if (res.status === 409) {
            const body = (await res.json().catch(() => null)) as {
              reason?: string;
              rev?: number;
            } | null;
            if (
              body?.reason === 'rev_mismatch' &&
              typeof body.rev === 'number'
            ) {
              applyCharacters((prev) =>
                prev.map((item) =>
                  item.id === id
                    ? ({ ...item, rev: body.rev } as Character)
                    : item,
                ),
              );
              return { status: 409, conflict: true };
            }
          }
          if (res.ok) {
            const stored = (await res.json().catch(() => null)) as {
              rev?: number;
            } | null;
            if (typeof stored?.rev === 'number') {
              applyCharacters((prev) =>
                prev.map((item) =>
                  item.id === id
                    ? ({ ...item, rev: stored.rev } as Character)
                    : item,
                ),
              );
            }
            revConflictRef.current.delete(id);
            if (!saveQueueRef.current?.hasPending(id)) {
              const uid = userRef.current?.uid;
              if (uid) removeUnsaved(uid, id);
            }
            notifyChannel({
              type: 'character',
              id,
              ...(typeof stored?.rev === 'number' ? { rev: stored.rev } : {}),
            });
            // Своё сохранение могло снять гейт — применяем отложенное чужое.
            // Именно макрозадача: в микрозадаче очередь ещё держит `inFlight`,
            // и проверка `hasPending()` не пропустила бы обновление.
            setTimeout(() => applyDeferredRef.current(), 0);
          }
          return { status: res.status, conflict: false };
        } catch (error) {
          console.error('Failed to update character:', error);
          return { status: null, conflict: false };
        }
      };

      const first = await attempt();
      if (!first.conflict) return first.status;
      const retry = await attempt();
      if (retry.conflict) revConflictRef.current.add(id);
      return retry.status;
    },
    [applyCharacters, notifyChannel],
  );

  // Очередь создаётся один раз: sendSave стабилен (useCallback с []),
  // а тост берётся через ref, чтобы не пересоздавать очередь.
  if (!saveQueueRef.current) {
    saveQueueRef.current = createSaveQueue<Character>({
      send: sendSave,
      settleMs: SAVE_SETTLE_MS,
      maxAttempts: SAVE_MAX_ATTEMPTS,
      retryDelayMs: SAVE_RETRY_DELAY_MS,
      onChange: (pending) => setPendingSaves(pending),
      onError: (id, _data, status) => {
        const conflict = revConflictRef.current.has(id);
        // Неудачная правка переживает закрытие приложения: кладём патч на
        // устройство и предлагаем повтор из тоста/индикатора.
        persistUnsaved(id);
        toastRef.current({
          variant: 'destructive',
          title: tRef.current('common.saveFailed'),
          description: conflict
            ? tRef.current('common.saveConflictDesc')
            : status === 409
              ? tRef.current('common.quotaExceeded')
              : tRef.current('common.saveFailedDesc'),
          action: (
            <ToastAction
              altText={tRef.current('common.retry')}
              onClick={() => saveQueueRef.current?.retryAll()}
            >
              {tRef.current('common.retry')}
            </ToastAction>
          ),
        });
        // Массовый редактор снимает «сохранено»: подтверждения нет.
        emitCharacterSaveResult(id, false);
      },
      onSaved: (id) => {
        emitCharacterSaveResult(id, true);
      },
    });
  }

  const enqueueSave = useCallback(
    (id: string, data: Partial<Character>) => {
      saveQueueRef.current?.enqueue(id, data, {
        page: PAGE_ID,
        seq: nextSeq(id),
      });
    },
    [nextSeq],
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
    if (pending.kind === 'list') {
      void refreshCharactersRef.current?.('focus');
    } else {
      void refreshCharacterRef.current?.(pending.id, 'focus');
    }
  }, []);

  useEffect(() => {
    applyDeferredRef.current = applyDeferredRemote;
    refreshCharactersRef.current = refreshCharacters;
    refreshCharacterRef.current = refreshCharacter;
  }, [applyDeferredRemote, refreshCharacters, refreshCharacter]);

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
      if (!message || !userRef.current) return;
      if (message.type === 'list') {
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
  }, []);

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
        enqueueSave(entry.id, entry.data as Partial<Character>);
      }
      if (conflicts.length > 0) setRestoredPatches(conflicts);
    },
    [enqueueSave, applyCharacters],
  );

  /**
   * ─── LANDMARK: FLUSH ON UNLOAD / HIDE ───
   * Если вкладку закрывают/перезагружают/прячут с несохранёнными правками —
   * досылаем их через keepalive (fetch без await, браузер не обрывает такой
   * запрос). `__seq` в теле гарантирует, что сервер не применит этот снимок
   * поверх более новой правки и сам не будет перетёрт запоздавшим PUT.
   *
   * `pagehide` и `visibilitychange` нужны потому, что мобильные браузеры
   * (Safari/iOS, Chrome Android) часто НЕ вызывают `beforeunload`, а просто
   * выбрасывают вкладку — и 250 мс ожидания очереди пропадали.
   *
   * `blurActiveField` — принудительный blur: часть полей (имя, описание,
   * заметки в инвентаре/навыках) сохраняется только по onBlur. Без этого их
   * правка не попадала ни в очередь, ни в снимок — и молча терялась при
   * перезагрузке/закрытии страницы. blur вызывается ДО снимка, поэтому
   * обработчик onBlur успевает положить данные в очередь.
   */
  const flushPending = useCallback(
    (options: { blurActiveField?: boolean } = {}): number => {
      const queue = saveQueueRef.current;
      const userId = userRef.current?.uid;
      if (!queue) return 0;

      if (options.blurActiveField && typeof document !== 'undefined') {
        const active = document.activeElement;
        if (active instanceof HTMLElement) active.blur();
      }

      const snapshot = queue.snapshotAll();
      if (userId) {
        for (const { id, data, meta } of snapshot) {
          try {
            const local = charactersRef.current.find((item) => item.id === id);
            fetch(`/api/characters/${id}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                ...ifMatchHeaders(
                  typeof local?.rev === 'number' ? local.rev : undefined,
                ),
              },
              body: JSON.stringify({
                ...data,
                __page: PAGE_ID,
                __seq: meta?.seq,
              }),
              keepalive: true,
            }).catch(() => undefined);
            // Даже если keepalive уйдёт, при следующем старте запись сверяется
            // с сервером и исчезает, когда патч уже применён.
            persistUnsaved(id);
          } catch {
            // keepalive может быть недоступен — тогда сработает диалог ниже.
            persistUnsaved(id);
          }
        }
      }
      return snapshot.length;
    },
    [persistUnsaved],
  );

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const pending = flushPending({ blurActiveField: true });
      if (pending > 0 || hasUnsavedChangesRef.current) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    // pagehide/visibilitychange — без диалога, только досылка.
    // pagehide = вкладку реально убирают → фиксируем и поле, которое в фокусе.
    // visibilitychange = просто переключили таб → фокус не трогаем.
    const handleHide = () => {
      flushPending({ blurActiveField: true });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushPending();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleHide);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleHide);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [flushPending]);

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
          console.error('Failed to load characters:', err);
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
            console.error('Failed to create pending character:', err);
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
  ]);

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
    if (!user || pathname !== '/') return;
    void refreshCharacters('dashboard');
  }, [pathname, user, refreshCharacters]);

  /**
   * LANDMARK: FRESHNESS_TRIGGERS
   * Возврат в приложение перечитывает данные: `visibilitychange`, `focus`,
   * `pageshow` с `persisted` (bfcache) и `online`. На дашборде — список, на
   * листе — только этот лист. Гейт грязных форм и очереди живёт внутри
   * refresh-функций: при несохранённом вводе обновление откладывается, а не
   * затирает правки.
   */
  useEffect(() => {
    if (!user) return;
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
  }, [pathname, user, refreshCharacters, refreshCharacter]);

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
    if (!user || typeof window === 'undefined') return;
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
  }, [pathname, user, refreshCharacters, refreshCharacter]);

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
        console.error('Failed to create character:', error);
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
          Boolean(moduleForCharacter(char)?.findEmbedded?.(char, id)),
        );
        if (!owner) return;
        const updated = moduleForCharacter(owner)?.updateEmbedded?.(
          owner,
          id,
          data as Readonly<Record<string, unknown>>,
        );
        if (!updated) return;
        applyCharacters((prev) =>
          prev.map((char) => (char.id === owner.id ? updated.character : char)),
        );
        // Побочный эффект вынесен из state-апдейтера: он выполняется ровно
        // один раз и не дублируется в StrictMode.
        enqueueSave(owner.id, updated.patch);
        return;
      }

      // Листа нет в аккаунте (например, демо-лист на /demo): писать некуда.
      // Без этой проверки PUT уходил на несуществующий id → 404 и тост
      // «не сохранено», хотя пользователь правил демо-превью.
      if (!charactersRef.current.some((c) => c.id === id)) return;

      applyCharacters((prev) =>
        prev.map((c) => (c.id === id ? ({ ...c, ...data } as Character) : c)),
      );
      enqueueSave(id, data);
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
      console.error('Failed to create pending character:', error);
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
          console.error('Failed to archive character:', err);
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
          console.error('Failed to delete character:', error);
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
        for (const char of characters) {
          const embedded = moduleForCharacter(char)?.findEmbedded?.(char, id);
          if (embedded) return { ...char, ...embedded } as any;
        }
        return undefined;
      }
      return characters.find((c) => c.id === id);
    },
    [characters],
  );

  /**
   * Дождаться, пока очередь сохранений опустеет. Сначала снимаем фокус:
   * часть полей пишет данные только по onBlur, и без blur последняя правка
   * не попадёт даже в очередь.
   */
  const hasPendingSaves = useCallback(
    (id?: string) => saveQueueRef.current?.hasPending(id) ?? false,
    [],
  );

  const flushSaves = useCallback(async () => {
    if (typeof document !== 'undefined') {
      const active = document.activeElement;
      if (active instanceof HTMLElement) active.blur();
    }
    // Дать обработчикам onBlur положить данные в очередь в текущем тике.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await saveQueueRef.current?.idle();
    // Очередь опустела — можно применить отложенное чужое обновление.
    applyDeferredRef.current();
  }, []);

  const retryPendingSaves = useCallback(() => {
    saveQueueRef.current?.retryAll();
  }, []);

  const applyRestoredPatches = useCallback(() => {
    if (!userRef.current?.uid) return;
    for (const entry of restoredPatches) {
      applyCharacters((prev) =>
        prev.map((item) =>
          item.id === entry.id
            ? ({ ...item, ...entry.data } as Character)
            : item,
        ),
      );
      enqueueSave(entry.id, entry.data as Partial<Character>);
    }
    setRestoredPatches([]);
  }, [restoredPatches, enqueueSave, applyCharacters]);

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
    characters,
    reorderCharacters,
    getCharacter,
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
    setHasUnsavedChanges: setHasUnsavedChangesNow,
    refreshCharacters,
    refreshCharacter,
    hideNotes,
    setHideNotes,
    showEditButtons,
    setShowEditButtons,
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
      {children}
    </CharacterContext.Provider>
  );
}

export function useCharacterContext() {
  const context = useContext(CharacterContext);
  if (context === undefined) {
    throw new Error(
      'useCharacterContext must be used within a CharacterProvider',
    );
  }
  return context;
}
