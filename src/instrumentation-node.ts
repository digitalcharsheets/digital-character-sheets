/**
 * ─── LANDMARK: NODE INSTRUMENTATION ─────────────────────────────────────────
 * Node-only часть `src/instrumentation.ts`: Next.js вызывает её один раз при
 * старте серверного процесса (dev и production). Здесь выполняется стартовая
 * проверка данных:
 *   • preflight версий данных (data-baseline): старые/неизвестные файлы
 *     останавливают старт до maintenance, нормализации и карантина;
 *   • недостающие поля в `users/<uid>/user.json` (текущий шаблон);
 *   • пересборка индекса логинов;
 *   • создание служебного администратора, если активных админов нет.
 *
 * Подробности и отчёт — в `src/lib/startup.ts`. На Edge-рантайме файловых
 * операций нет, поэтому туда этот модуль не импортируется: выбор рантайма —
 * в `src/instrumentation.ts`.
 *
 * Здесь же — журнал `http.request` по завершении ответа (фактический статус
 * route handler'а, а не pass-through 200 proxy) и суточный таймер обслуживания:
 * корзина, просроченные инвайты столов, журнал согласий, почтовые
 * токены/файлы и старые копии карантина.
 * Без него часть уборок случалась бы только на старте, а политика обещает
 * уничтожение в срок (14 дней корзины, не более 30 дней на уничтожение).
 *
 * Модуль держится отдельно от `instrumentation.ts`, чтобы Turbopack не тянул
 * Node-only граф (`fs`/`path`/`process.*`) в Edge-компиляцию instrumentation.
 */
import { logFailure, logInfo, logWarn } from './lib/log';

export async function registerNode(): Promise<void> {
  // Форма всех `DCS_*` проверяется до файловых операций: опечатка в
  // `DCS_HISTORY_MAX_BYTES` или `DCS_PUBLIC_URL` должна падать на старте, а
  // не тихо подменяться default при первом запросе.
  const { resolveEdgeMode, validateRuntimeEnv } = await import('./lib/env');
  validateRuntimeEnv();

  // Журнал запросов ставим на завершение HTTP-ответа, а не в proxy: только там
  // известен фактический статус route handler'а (401/429/413/5xx), а не
  // pass-through 200 прокси. Регистрация до старта сервера и до тяжёлого
  // startup, чтобы не потерять первые запросы.
  const { startHttpRequestLogging } = await import('./lib/http-request-log');
  startHttpRequestLogging();

  // LAN — осознанный отказ от HTTPS в доверенной сети: оператор должен видеть
  // это в журнале при каждом старте, а не только в README. Пишем до тяжёлого
  // startup, чтобы предупреждение осталось и при его падении; секретов и
  // cookie в полях нет.
  if (process.env.DCS_LAN === '1' && !lanModeWarningLogged) {
    lanModeWarningLogged = true;
    logWarn('lan_mode', {
      edge: resolveEdgeMode(),
      tls: 'none',
      trust: 'trusted-network-only',
    });
  }

  // Битый `DCS_TOTP_KEY` должен падать на старте, а не при первом входе
  // пользователя с включённым вторым фактором.
  const { validateTotpKeyConfig } = await import('./lib/security/totp');
  validateTotpKeyConfig();

  const { runStartupMaintenance } = await import('./lib/startup');
  try {
    await runStartupMaintenance();
  } catch (error) {
    // Preflight уже напечатал список файлов и команду обновления; сервер на
    // неподготовленных данных не должен перейти к обслуживанию запросов.
    // Имя проверяем и отдельно: в сборке instrumentation и startup могут
    // оказаться в разных чанках, и `instanceof` между ними не сработает.
    const { DataBaselineError } = await import('./lib/data-baseline');
    const baselineFailure =
      error instanceof DataBaselineError ||
      (error instanceof Error && error.name === 'DataBaselineError');
    if (baselineFailure) process.exit(1);
    throw error;
  }

  // Worker — после нормализации профилей и индексов: первое письмо не должно
  // увидеть v6-профиль или пустой индекс адресов. При выключенной почте он
  // просто не стартует.
  const { startMailWorker } = await import('./lib/mail/worker');
  startMailWorker();

  // Watchdog только пишет в лог: жёсткий предел памяти — забота супервизора
  // (cgroup/systemd), а не приложения.
  const { startMemoryWatchdog } = await import('./lib/memory-watchdog');
  startMemoryWatchdog();

  scheduleMaintenanceSweep();
}

/**
 * Next зовёт `register()` один раз на процесс; флаг страхует повторный вызов
 * того же модуля (тесты, ручной повтор) от дубля предупреждения в журнале.
 */
let lanModeWarningLogged = false;

/** Раз в сутки: сроки хранения не должны зависеть от рестартов и визитов. */
const MAINTENANCE_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;

function scheduleMaintenanceSweep(): void {
  const sweep = () => {
    void import('./lib/trash')
      .then(({ cleanupExpiredTrash }) => cleanupExpiredTrash({ force: true }))
      .catch((error) => {
        logFailure('maintenance.trash.failed', error);
      });
    // Тот же такт: строки журнала согласий удалённых аккаунтов живут три
    // года, потом исчезают — без внешнего cron и без рестарта.
    void import('./lib/legal/consents')
      .then(({ pruneErasedConsents }) => pruneErasedConsents())
      .catch((error) => {
        logFailure('maintenance.consents.failed', error);
      });
    // Почтовый retention: очередь не должна расти вечно, а токены — жить
    // после TTL, даже если процесс не перезапускали.
    void import('./lib/mail/tokens')
      .then(({ pruneEmailTokens }) => pruneEmailTokens())
      .catch((error) => {
        logFailure('maintenance.mail_tokens.failed', error);
      });
    void import('./lib/mail/outbox')
      .then(({ cleanupMailStorage }) => cleanupMailStorage())
      .catch((error) => {
        logFailure('maintenance.mail_cleanup.failed', error);
      });
    // Истёкший инвайт стола на старте уже снимается, но процесс живёт
    // месяцами: без суточного такта он оставался бы в party.json до рестарта.
    void import('./lib/parties/sweep')
      .then(({ sweepPartyRecords }) => sweepPartyRecords())
      .then((report) => {
        if (report.expiredInvites > 0 || report.prunedNamedInvites > 0) {
          logInfo('maintenance.parties.swept', {
            expiredInvites: report.expiredInvites,
            prunedNamedInvites: report.prunedNamedInvites,
          });
        }
        for (const issue of report.issues) {
          logWarn('maintenance.parties.issue', { issue });
        }
      })
      .catch((error) => {
        logFailure('maintenance.parties.failed', error);
      });
    // Копии битых файлов — диагностика, а не вечное хранилище; report.jsonl
    // остаётся историей, удаляются только старые копии.
    void import('./lib/character-quarantine')
      .then((module) => module.pruneExpiredQuarantine())
      .then((report) => {
        if (report.removed > 0) {
          logInfo('maintenance.quarantine.cleaned', {
            removed: report.removed,
          });
        }
        for (const issue of report.errors) {
          logWarn('maintenance.quarantine.issue', { issue });
        }
      })
      .catch((error) => {
        logFailure('maintenance.quarantine.failed', error);
      });
  };

  const timer = setInterval(sweep, MAINTENANCE_SWEEP_INTERVAL_MS);
  // Таймер не должен держать процесс живым в тестах и CLI-скриптах.
  if (typeof timer.unref === 'function') timer.unref();
}
