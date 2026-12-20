// src/context/characters/context.ts
'use client';

import { createContext, useContext } from 'react';

import type { DraftCharacter } from '@/lib/pending-draft';
import type { SharePermissions } from '@/lib/share-permissions';
import type { Character } from '@/lib/types';

export type RefreshReason =
  | 'bootstrap'
  | 'dashboard'
  | 'focus'
  | 'cross-tab'
  | 'retry'
  | 'poll'
  // Смена языка: summary-подпись карточки локализована на сервере.
  | 'language'
  // Импорт создаёт листы на сервере мимо контекста: без перечитывания новый
  // id не найдётся в кэше, и страница ответит «Character not found».
  | 'import';

/**
 * Чем закончилось перечитывание. Нужен опросу: `error` включает backoff,
 * `not-modified`/`ok` его сбрасывают, `skipped` (грязная форма, очередь,
 * уже идущий запрос) не считается ошибкой, `unauthorized` останавливает опрос.
 */
export type RefreshResult =
  'ok' | 'not-modified' | 'missing' | 'error' | 'skipped' | 'unauthorized';

/**
 * Адаптер вложенных существ: его регистрирует лист персонажа, когда движок
 * редакции уже загружен. Так спутники работают, а провайдер не тянет реестр
 * в первый кадр (см. `registerCompanionEngine`).
 */
export interface CompanionEngine {
  findEmbedded: (
    character: Character,
    id: string,
  ) => Readonly<Record<string, unknown>> | undefined;
  updateEmbedded: (
    character: Character,
    id: string,
    data: Readonly<Record<string, unknown>>,
  ) => { character: Character; patch: Partial<Character> } | undefined;
}

export interface CharacterContextType {
  /**
   * Загруженный список: на дашборде карточки-сводки (лёгкие записи с готовой
   * подписью `CardSummary`), на страницах листа и в массовом редакторе —
   * полные листы. Пока режим переключается, список пуст, а `isLoaded` false.
   */
  characters: Character[];
  getCharacter: (id: string) => Character | undefined;
  /**
   * Лист регистрирует адаптер вложенных существ на время жизни; `null` —
   * снять. Без него спутники недоступны, но остальной контекст работает.
   */
  registerCompanionEngine: (engine: CompanionEngine | null) => void;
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
  /**
   * Есть неотправленные локальные черновики (реестр секций). Ведёт реестр,
   * а не секции: секция отдаёт `dirty` через `useSectionDraft`.
   */
  hasUnsavedChanges: boolean;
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
  /**
   * Глобальный режим правки листа: по умолчанию `false` (просмотр). Включает
   * все секции и компаньона; уходит из шапки/мобильного рейла. Режим не
   * запоминается между визитами.
   */
  editMode: boolean;
  setEditMode: (val: boolean) => void;
  /**
   * Только просмотр: гостевая ссылка. В отличие от `editMode: false` тут не
   * просто закрыты поля ввода, а ещё и скрыты Add-кнопки/быстрые действия,
   * которые меняют данные.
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

export function useCharacterContext() {
  const context = useContext(CharacterContext);
  if (context === undefined) {
    throw new Error(
      'useCharacterContext must be used within a CharacterProvider',
    );
  }
  return context;
}
