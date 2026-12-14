/**
 * ─── LANDMARK: STORAGE / CLIENT ENTRY ───────────────────────────────────────
 * Клиентская часть storage: движок сохранения и очередь.
 *
 * Здесь нет React-контекстов и `node:*`: модуль собирается в браузер. Транспорт
 * (fetch), тосты и диалоги остаются у экрана-адаптера; движок отвечает за
 * статус, версию, таймеры, коалесинг и повторы.
 */

export {
  createSaveRegistry,
  type SheetSaveEntry,
  type SheetSaveRegistry,
  type SheetSaveRegistryStore,
} from './registry';

export {
  createSaveQueue,
  type PendingSave,
  type SaveMeta,
  type SaveQueue,
  type SaveQueueOptions,
} from './queue';

export {
  createSaveController,
  saveManually,
  type SaveAdapter,
  type SaveController,
  type SaveControllerOptions,
  type SavePolicy,
  type SaveResult,
  type SaveStatus,
} from './controller';
