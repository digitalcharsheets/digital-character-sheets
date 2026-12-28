import type { ChangeEvent } from '@/lib/events';

/**
 * ─── LANDMARK: LIVE TRANSPORT TYPES ────────────────────────────────────────
 * Ядро не знает, какой ресурс изменился: адаптер сам решает, кому и что
 * сообщить. Тип события шины нужен только для типизации обработчика, а не
 * для доменной логики транспорта.
 */

export type LiveConnectionTags = {
  ip?: string;
  userId?: string;
  partyId?: string;
  token?: string;
};

export interface LiveConnection {
  readonly id: number;
  readonly tags: LiveConnectionTags;
  /** Данные адаптера (например, разрешённые темы); транспорт их не читает. */
  readonly meta: unknown;
  sendChanged(data?: unknown): void;
  close(gone?: boolean): void;
}

export interface LiveHub {
  readonly key: string;
  readonly connections: readonly LiveConnection[];
  broadcastChanged(data?: unknown): void;
  broadcastPing(): void;
  closeAll(gone?: boolean): void;
}

export interface LiveHubHandlers {
  onEvent(event: ChangeEvent, hub: LiveHub): void | Promise<void>;
  onHeartbeat?(hub: LiveHub): void | Promise<void>;
  /** Очистка адаптера при закрытии последнего соединения хаба. */
  onDispose?(): void;
}

export interface OpenLiveStreamOptions {
  request: Request;
  hubKey: string;
  tags: LiveConnectionTags;
  /** Данные соединения для адаптера; транспорт их не читает. */
  meta?: unknown;
  /**
   * Вызывается один раз при создании хаба. Следующие соединения того же хаба
   * используют тот же обработчик и один слушатель шины.
   */
  createHub: () => LiveHubHandlers;
  /** Дополнительные заголовки (например, security-заголовки адаптера). */
  responseHeaders?: Record<string, string>;
}

export type OpenLiveStreamResult =
  { ok: true; response: Response } | { ok: false; limitReached: true };
