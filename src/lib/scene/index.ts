/**
 * ─── LANDMARK: SCENE SYSTEM ────────────────────────────────────────────────
 * Единственный публичный вход системы сцен: документ, лимиты, валидация,
 * операции редактирования и ошибки. Внутреннее устройство (`model/`, `ops/`,
 * `validation/`) — не контракт: снаружи импортируют только `@/lib/scene`.
 *
 * Система не знает партий, грантов и display-токенов: на вход приходят уже
 * авторизованные данные, а цвет/HP/видимость токена добавляют адаптеры
 * parties/display. Хранение сцены (files, locks, `requireGm`) живёт в parties,
 * HTTP-обвязка — тоже там; здесь только чистые операции над документом.
 *
 * Пока контракт широкий (экспорт всех чистых модулей) — это де-факто
 * публичный API, который сужается по мере разрезки UI и parties.
 */
export * from './model';
export * from './wall-mode';
export * from './defaults';
export * from './limits';
export * from './palette';
export * from './errors';
export * from './save-body';
export * from './render-model';
export * from './token-motion';
export * from './fit-view';
export * from './location-composite';
export * from './path-geometry';
export * from './surface-style';
export * from './surface-paint';
export * from './surface-texture';
export * from './occlusion';
export * from './occlusion-labels';
export * from './diorama';
export * from './skew';
export * from './transform';
export * from './world-geometry';
export * from './ops/curve';
export * from './ops/edit';
export * from './ops/tokens';
export { updatePolylineWidth } from './ops/stroke-width';
export { updateWallMode } from './ops/wall-mode';
export * from './ops/transform';
export * from './ops/path';
export * from './ops/duplicate';
export * from './ops/group';
export * from './ops/token-group';
export * from './ops/knife';
export * from './ops/boolean';
export * from './ops/csg';
export * from './ops/selection';
export * from './ops/walls';
export * from './validation';
export * from './curve-sampling';
export * from './scene-lod';
export * from './ops/vertex-edit';
export * from './templates';
export * from './user-templates';
export * from './clipboard';
export * from './duplicate-scene';
export * from './export-plan';
export * from './export-svg';
export * from './label-layout';
