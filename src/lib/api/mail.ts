import type { MailRuntimeConfig } from '@/lib/mail/config';

import { jsonError } from './respond';

/**
 * Единый 503-ответ для почтовых endpoint'ов: выключенный канал и неполная
 * конфигурация различаются машинным `reason`. `null` — канал готов.
 */
export function mailChannelError(
  mail: MailRuntimeConfig,
): ReturnType<typeof jsonError> | null {
  if (!mail.enabled) {
    return jsonError(503, 'Mail is disabled.', 'mail_disabled');
  }
  if (!mail.available) {
    return jsonError(503, 'Mail is unavailable.', 'mail_unavailable');
  }
  return null;
}
