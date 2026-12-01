import { withDataLock } from '../data-lock';
import { EMAIL_OTP_TTL_MS } from '../security/email-otp-store';
import { getStoredUser } from '../server-auth';
import { readSiteSettingsCached } from '../site-settings';
import { writeStoredUser, type StoredUser } from '../user-schema';
import { normalizeEmail } from './address';
import { getMailRuntimeConfig, type MailRuntimeConfig } from './config';
import {
  claimNextMail,
  dropMail,
  markFailed,
  markSent,
  recoverStaleSending,
} from './outbox';
import { isEmailTokenHashActive } from './tokens';
import {
  createMailTransport,
  type MailTransport,
  type OutgoingMail,
} from './transport';

/**
 * ─── LANDMARK: MAIL WORKER ──────────────────────────────────────────────────
 * Единственный отправитель писем. Запускается из `instrumentation.ts` только
 * при `mail.enabled=true` и готовом конфиге; тик — 5 секунд, до 10 писем за
 * тик. Перед отправкой worker перечитывает профиль: получатель мог смениться,
 * аккаунт — быть заблокирован, токен — погаснуть.
 *
 * Ошибки не пробрасываются наружу: одно письмо не должно останавливать
 * очередь. 5xx на RCPT — жёсткий bounce: адрес помечается `bounced`, письма
 * на него прекращаются до ручного сброса или смены адреса.
 */

const MAIL_TICK_MS = 5000;
const MAIL_BATCH = 10;

export interface ProcessMailResult {
  sent: number;
  failed: number;
  skipped: number;
  processed: number;
}

export interface ProcessMailOptions {
  config?: MailRuntimeConfig;
  transport?: MailTransport;
  nowMs?: number;
  max?: number;
}

/** Получатель и вид письма, которые больше не актуальны. */
function recipientProblem(
  job: {
    kind: string;
    event?: string;
    recipientKind: string;
    to: string;
    tokenHash?: string;
    createdAt: string;
  },
  user: StoredUser,
): string | null {
  // Уведомления «аккаунт заблокирован» и «почта удалена» отправляются уже
  // после изменения состояния, поэтому блокировка для них — не препятствие.
  const explicit =
    job.kind === 'security' &&
    (job.event === 'account_blocked' || job.event === 'email_removed');
  if (user.isBlocked && !explicit) return 'account_blocked';
  if (job.recipientKind === 'pending') {
    const pending = normalizeEmail(user.pendingContactEmail);
    if (!pending || pending !== job.to) return 'pending_email_changed';
    return null;
  }
  if (job.recipientKind === 'former') {
    // Старый адрес получает только уведомление «канал изменился»; текущий
    // contactEmail тут ни при чём.
    return null;
  }

  const contact = normalizeEmail(user.contactEmail);
  if (!contact || contact !== job.to) return 'contact_email_changed';
  if (user.contactEmailStatus === 'bounced') return 'bounced';

  const needsVerified =
    job.kind === 'reset' ||
    job.kind === 'security' ||
    job.kind === 'service' ||
    job.kind === 'test' ||
    job.kind === 'email_otp';
  if (needsVerified && !user.contactEmailVerifiedAt) return 'not_verified';
  /*
    Код входа живёт десять минут. Письмо, которое пролежало в очереди дольше,
    содержит мёртвый код: отправлять его — только путать человека, поэтому
    снимаем его так же, как письмо выключенного способа.
  */
  if (job.kind === 'email_otp') {
    if (!user.emailOtpEnabled) return 'email_otp_disabled';
    const createdAt = Date.parse(job.createdAt);
    if (!Number.isFinite(createdAt)) return 'invalid_job';
    if (Date.now() - createdAt > EMAIL_OTP_TTL_MS) return 'code_expired';
  }
  return null;
}

async function markContactBounced(uid: string, email: string): Promise<void> {
  await withDataLock(async () => {
    const user = await getStoredUser(uid);
    if (!user) return;
    if (normalizeEmail(user.contactEmail) !== email) return;
    await writeStoredUser(uid, {
      ...user,
      contactEmailStatus: 'bounced',
      updatedAt: new Date().toISOString(),
    });
  });
}

function errorResponseCode(error: unknown): number | undefined {
  const code = (error as { responseCode?: unknown }).responseCode;
  return typeof code === 'number' ? code : undefined;
}

/**
 * Обработать очередь. Возвращает счётчики; тесты вызывают напрямую с fake
 * транспортом, production — из интервала.
 */
export async function processMailQueue(
  options: ProcessMailOptions = {},
): Promise<ProcessMailResult> {
  const config = options.config ?? getMailRuntimeConfig();
  const result: ProcessMailResult = {
    sent: 0,
    failed: 0,
    skipped: 0,
    processed: 0,
  };
  if (!config.available) return result;

  // Пауза действует сразу: worker не берёт новые письма, уже взятые —
  // досылает (они в sending и вернутся после таймаута только при падении).
  const settings = await readSiteSettingsCached();
  if (settings.mail?.paused) return result;

  const transport = options.transport ?? createMailTransport(config);
  const nowMs = options.nowMs ?? Date.now();
  const max = options.max ?? MAIL_BATCH;

  await recoverStaleSending(nowMs);

  for (let i = 0; i < max; i += 1) {
    const job = await claimNextMail(nowMs);
    if (!job) break;
    result.processed += 1;

    const user = await getStoredUser(job.uid);
    if (!user) {
      await dropMail(job, 'user_missing', nowMs);
      result.skipped += 1;
      continue;
    }

    const problem = recipientProblem(job, user);
    if (problem) {
      await dropMail(job, problem, nowMs);
      result.skipped += 1;
      continue;
    }

    if (
      job.tokenHash &&
      !(await isEmailTokenHashActive(job.tokenHash, nowMs))
    ) {
      await dropMail(job, 'token_inactive', nowMs);
      result.skipped += 1;
      continue;
    }

    const mail: OutgoingMail = {
      to: job.to,
      from: config.from,
      subject: job.subject,
      text: job.text,
      html: job.html,
    };

    try {
      const { messageId } = await transport.send(mail);
      await markSent(job, messageId, nowMs);
      result.sent += 1;
    } catch (error) {
      const responseCode = errorResponseCode(error);
      const hardBounce = responseCode !== undefined && responseCode >= 500;
      if (hardBounce && job.recipientKind === 'contact') {
        await markContactBounced(job.uid, job.to);
      }
      await markFailed(job, error, { hardBounce, nowMs });
      result.failed += 1;
    }
  }

  return result;
}

interface MailWorkerState {
  timer: ReturnType<typeof setInterval>;
}

const WORKER_KEY = Symbol.for('dcs.mail.worker');

function workerState(): MailWorkerState | undefined {
  return (globalThis as Record<symbol, unknown>)[WORKER_KEY] as
    MailWorkerState | undefined;
}

/**
 * Запустить периодический воркер. Повторный вызов (Next dev/HMR) не создаёт
 * второй таймер. Таймер `unref`, чтобы не держать процесс в тестах/CLI.
 */
export function startMailWorker(): void {
  if (workerState()) return;

  const config = getMailRuntimeConfig();
  if (!config.available) return;

  let transport: MailTransport;
  try {
    transport = createMailTransport(config);
  } catch (error) {
    console.error(
      '[dcs] mail: транспорт не создан —',
      error instanceof Error ? error.message : error,
    );
    return;
  }

  const tick = () => {
    void processMailQueue({ config, transport }).catch((error) => {
      console.error(
        '[dcs] mail: тик очереди не удался —',
        error instanceof Error ? error.message : error,
      );
    });
  };

  const timer = setInterval(tick, MAIL_TICK_MS);
  if (typeof timer.unref === 'function') timer.unref();
  (globalThis as Record<symbol, unknown>)[WORKER_KEY] = { timer };
}
