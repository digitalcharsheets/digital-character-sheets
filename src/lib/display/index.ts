/**
 * ─── LANDMARK: DISPLAY SYSTEM ────────────────────────────────────────────
 * Публичный вход системы публичного экрана: ссылка и её статус (`link`),
 * allowlist-пейлоад (`payload`), политика токена/срока (`policy`), общие
 * view-помощники (`view`), плавное движение (`motion`) и SSE-транспорт
 * инвалидаций (`access`/`event-stream`). Экран не знает, как хранятся столы:
 * данные приходят из parties только на чтение, рендер — из scene.
 */
export * from './access';
export * from './event-stream';
export * from './link';
export * from './motion';
export * from './payload';
export * from './policy';
export * from './view';
export * from './view-override';
