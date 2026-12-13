import type { TranslationKey, TranslationVars } from '@/lib/i18n';

/**
 * Перевод с проверенным статически ключом. Секции получают его пропом, чтобы
 * не тянуть контекст и оставаться разметкой с обработчиками.
 */
export type Translate = (key: TranslationKey, vars?: TranslationVars) => string;

export type AuthMode = 'login' | 'register' | 'recover';

export interface AuthFailure {
  error?: string;
  reason?: string;
}

/**
 * Второй фактор: после верного пароля сервер сессии не выдаёт, а присылает
 * список способов. `method === null` — экран выбора (так бывает, когда
 * доступны и приложение, и почта); иначе сразу ввод кода.
 */
export interface TwoFactorState {
  methods: Array<'totp' | 'email'>;
  method: 'totp' | 'email' | null;
  sentTo: string | null;
  retryAt: number | null;
}
