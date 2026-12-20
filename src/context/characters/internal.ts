// src/context/characters/internal.ts
/**
 * ─── LANDMARK: CHARACTER CONTEXT INTERNALS ──────────────────────────────────
 * Общие примитивы провайдера и его хуков: таймаут загрузки, доступ к
 * sessionStorage и типы, которые встречаются на границе нескольких модулей.
 * Вынесены отдельно, чтобы один и тот же код не жил в двух хуках и чтобы
 * хуки не зависели друг от друга по кругу.
 * ────────────────────────────────────────────────────────────────────────────
 */

import type { useTranslation } from '@/context/language-context';
import type { useToast } from '@/hooks/use-toast';
import type { CharacterListMode } from '@/lib/characters/shared';
import type { CharacterChannelMessage } from '@/lib/freshness-channel';
import type { Character } from '@/lib/types';

/**
 * LANDMARK: CHARACTERS_LOAD_TIMEOUT
 * GET /api/characters не должен висеть вечно: при обрыве сети/зависшем
 * прокси промис никогда не завершится, и приложение навсегда останется на
 * индикаторе загрузки (`PageLoader`). Через 15 секунд показываем экран ошибки
 * с кнопкой «Повторить».
 */
export const CHARACTERS_LOAD_TIMEOUT_MS = 15_000;

/**
 * Режим загруженного списка: `summary` — карточки дашборда, `full` — полные
 * листы. `guest` — гость без сессии (список пуст). `null` — ещё не грузили.
 */
export type LoadedCharactersMode = CharacterListMode | 'guest' | null;

/**
 * URL списка для режима. Summary — отдельный запрос карточек с готовой
 * подписью `CardSummary`; полный список остаётся прежним `/api/characters`.
 */
export function characterListUrl(mode: CharacterListMode): string {
  return mode === 'summary'
    ? '/api/characters?view=summary'
    : '/api/characters';
}

export function createFetchTimeout(ms: number): {
  signal: AbortSignal;
  clear: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/**
 * sessionStorage может быть недоступен (приватный режим, SSR) — тогда
 * черновик просто не читается и не пишется, но приложение не падает.
 */
export function readSession(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

export function removeSession(key: string): void {
  try {
    if (typeof window !== 'undefined') sessionStorage.removeItem(key);
  } catch {
    // недоступное хранилище — нечего чистить
  }
}

/**
 * Чужое обновление, отложенное до конца своих сохранений: поверх
 * несохранённого ввода его применять нельзя.
 */
export type RemotePending =
  { kind: 'list' } | { kind: 'character'; id: string };

/**
 * Единая точка изменения списка: ref обновляется синхронно, поэтому
 * следующие вызовы в том же тике видят актуальные данные.
 */
export type ApplyCharacters = (
  updater: (prev: Character[]) => Character[],
) => void;

/** Сообщение другим вкладкам об изменении данных. */
export type NotifyChannel = (message: CharacterChannelMessage) => void;

/** Тип тоста берём у самого хранилища, чтобы не расходиться с UI. */
export type ToastFn = ReturnType<typeof useToast>['toast'];

/** Тип перевода берём у `useTranslation`, чтобы ключи проверялись как раньше. */
export type TranslateFn = ReturnType<typeof useTranslation>['t'];
