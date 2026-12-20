import { getInstanceConfig, type InstanceConfig } from '../config';
import { logError } from '../log';
import { normalizeEmail } from './address';

/**
 * ─── LANDMARK: MAIL CONFIG ──────────────────────────────────────────────────
 * Готовность почтового канала. `mail.enabled` — только желание оператора:
 * канал доступен, если заполнены обязательные поля и есть канонический
 * `publicUrl`. Неполный конфиг не роняет процесс — он даёт `available=false`
 * и причину, а API отвечает `503 mail_unavailable`.
 *
 * `transport=file` пишет `.eml` вместо SMTP и разрешён только вне production:
 * в проде тихого «писем нет» быть не должно.
 *
 * Секреты сюда не логируются: причина отказа — код, не значения.
 */

export type MailAvailableReason =
  | 'disabled'
  | 'file_in_production'
  | 'bad_public_url'
  | 'bad_from'
  | 'bad_bounce_to'
  | 'smtp_incomplete'
  | 'smtp_auth_incomplete';

export interface MailRuntimeConfig {
  enabled: boolean;
  available: boolean;
  reason?: MailAvailableReason;
  transport: 'smtp' | 'file';
  from: string;
  bounceTo: string;
  ratePerMinute: number;
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    password: string;
    caFile: string;
  };
  publicUrl: string;
}

export interface MailConfigOptions {
  config?: InstanceConfig;
  env?: NodeJS.ProcessEnv;
  /** Не писать в лог причину недоступности (тесты). */
  log?: boolean;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function trimTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, '');
}

/**
 * Канонический URL ссылок: `instance.publicUrl`, иначе `DCS_PUBLIC_URL`.
 * HTTPS обязателен; HTTP допустим только для loopback вне production —
 * так работают тесты и локальный стенд, но не боевая ссылка в письме.
 */
function resolvePublicUrl(
  configured: string,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const value = configured.trim() || (env.DCS_PUBLIC_URL ?? '').trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol === 'https:') return trimTrailingSlashes(value);
  if (
    url.protocol === 'http:' &&
    env.NODE_ENV !== 'production' &&
    LOOPBACK_HOSTS.has(url.hostname)
  ) {
    return trimTrailingSlashes(value);
  }
  return null;
}

/** Адрес из значения вида `Имя <hero@example.com>` или просто адрес. */
function senderAddress(value: string): string | null {
  if (/[\r\n]/.test(value)) return null;
  const trimmed = value.trim();
  const match = trimmed.match(/<([^<>]+)>\s*$/);
  const candidate = match ? match[1] : trimmed;
  return normalizeEmail(candidate);
}

const loggedReasons = new Set<MailAvailableReason>();

function logUnavailable(reason: MailAvailableReason): void {
  if (loggedReasons.has(reason)) return;
  loggedReasons.add(reason);
  logError('mail.unavailable', {
    reason,
    // Текст сохранён для существующих алертов/доков; поля — для фильтрации.
    message: `[dcs] mail: недоступна — ${reason}`,
  });
}

/**
 * Текущая готовность почты. Значения берутся из инстанс-конфига (кэш на
 * процесс), env читается только для `DCS_PUBLIC_URL` и `NODE_ENV`.
 */
export function getMailRuntimeConfig(
  options: MailConfigOptions = {},
): MailRuntimeConfig {
  const config = options.config ?? getInstanceConfig();
  const env = options.env ?? process.env;
  const mail = config.mail;

  const base: MailRuntimeConfig = {
    enabled: mail.enabled,
    available: false,
    transport: mail.transport,
    from: mail.from.trim(),
    bounceTo: mail.bounceTo.trim(),
    ratePerMinute: mail.ratePerMinute,
    smtp: { ...mail.smtp },
    publicUrl: '',
  };

  const reject = (reason: MailAvailableReason): MailRuntimeConfig => {
    if (mail.enabled && options.log !== false) logUnavailable(reason);
    return { ...base, reason };
  };

  if (!mail.enabled) return reject('disabled');
  if (mail.transport === 'file' && env.NODE_ENV === 'production') {
    return reject('file_in_production');
  }

  const publicUrl = resolvePublicUrl(
    typeof config.instance.publicUrl === 'string'
      ? config.instance.publicUrl
      : '',
    env,
  );
  if (!publicUrl) return reject('bad_public_url');

  if (!senderAddress(base.from)) return reject('bad_from');
  if (base.bounceTo && !senderAddress(base.bounceTo)) {
    return reject('bad_bounce_to');
  }

  if (mail.transport === 'smtp') {
    const host = base.smtp.host.trim();
    const port = base.smtp.port;
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      return reject('smtp_incomplete');
    }
    const hasUser = base.smtp.user.trim() !== '';
    const hasPassword = base.smtp.password !== '';
    if (hasUser !== hasPassword) return reject('smtp_auth_incomplete');
    base.smtp.host = host;
  }

  return { ...base, available: true, publicUrl };
}
