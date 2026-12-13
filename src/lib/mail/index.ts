/**
 * ─── LANDMARK: MAIL ENTRY ───────────────────────────────────────────────────
 * Публичный вход почтового канала: конфигурация, адрес и индекс, очередь и
 * транспорт, письма и их потоки, машинные ошибки канала.
 *
 * Канал необязателен и не должен протекать в клиентский бандл: всё здесь
 * серверное (fs, SMTP, шифрование секретов).
 */

export * from './address';
export * from './campaign';
export * from './channel';
export * from './config';
export * from './email-index';
export * from './locale';
export * from './login-change';
export * from './messages';
export * from './notify-user';
export * from './outbox';
export * from './reset';
export * from './security-notify';
export * from './tokens';
export * from './templates/layout';
export * from './templates/login-code';
export * from './templates/reset';
export * from './templates/security';
export * from './templates/service';
export * from './templates/verify';
export * from './transport';
export * from './verify-flow';
