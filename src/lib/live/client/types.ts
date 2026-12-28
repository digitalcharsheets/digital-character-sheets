/** Публичные типы браузерного менеджера SSE-подписок. */
export type LiveClientStatus = 'connecting' | 'live' | 'fallback' | 'gone';

export interface LiveStatusInfo {
  /** Поток восстановился после обрыва; подписчику нужен снапшот. */
  reconnected: boolean;
}

export interface LiveChange {
  topics: readonly string[];
  revisions?: Readonly<Record<string, number>>;
}

export interface LiveSubscriber {
  topics: readonly string[];
  onChange(change: LiveChange): void;
  onStatus?(status: LiveClientStatus, info: LiveStatusInfo): void;
}

export interface LiveSubscription {
  readonly status: LiveClientStatus;
  /** Поменять темы без переоткрытия общего EventSource. */
  updateTopics(topics: readonly string[]): void;
  unsubscribe(): void;
}
