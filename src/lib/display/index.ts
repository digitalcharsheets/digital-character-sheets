/**
 * ─── LANDMARK: DISPLAY SYSTEM ────────────────────────────────────────────
 * Публичный вход системы публичного экрана: ссылка и её статус (`link`),
 * allowlist-пейлоад (`payload`), политика токена/срока (`policy`) и общие
 * view-помощники (`view`). Экран не знает, как хранятся столы: данные
 * приходят из parties только на чтение, рендер — из scene.
 */
export * from './link';
export * from './motion';
export * from './payload';
export * from './policy';
export * from './view';
export * from './view-override';
