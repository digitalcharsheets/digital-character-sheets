/**
 * ─── LANDMARK: NEXT.JS INSTRUMENTATION ──────────────────────────────────────
 * Next.js вызывает `register()` один раз при старте серверного процесса
 * (dev и production). Здесь выполняется стартовая проверка данных:
 *   • preflight версий данных (data-baseline): старые/неизвестные файлы
 *     останавливают старт до maintenance, нормализации и карантина;
 *   • недостающие поля в `users/<uid>/user.json` (текущий шаблон);
 *   • пересборка индекса логинов;
 *   • создание служебного администратора, если активных админов нет.
 *
 * Подробности и отчёт — в `src/lib/startup.ts`. На Edge-рантайме (если он
 * когда-нибудь понадобится) файловых операций нет, поэтому шаг пропускается.
 *
 * Здесь же — суточный таймер очистки корзины: без него просроченные копии
 * удалялись только на старте и при открытии архива, а политика обещает
 * уничтожение в срок (14 дней корзины, не более 30 дней на уничтожение).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  // Форма всех `DCS_*` проверяется до файловых операций: опечатка в
  // `DCS_HISTORY_MAX_BYTES` или `DCS_PUBLIC_URL` должна падать на старте, а
  // не тихо подменяться default при первом запросе.
  const { validateRuntimeEnv } = await import('./lib/env');
  validateRuntimeEnv();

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

  scheduleMaintenanceSweep();
}

/** Раз в сутки: сроки хранения не должны зависеть от рестартов и визитов. */
const TRASH_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000;

function scheduleMaintenanceSweep(): void {
  const sweep = () => {
    void import('./lib/trash')
      .then(({ cleanupExpiredTrash }) => cleanupExpiredTrash({ force: true }))
      .catch((error) => {
        console.error('[dcs] очистка корзины не удалась', error);
      });
    // Тот же такт: строки журнала согласий удалённых аккаунтов живут три
    // года, потом исчезают — без внешнего cron и без рестарта.
    void import('./lib/legal/consents')
      .then(({ pruneErasedConsents }) => pruneErasedConsents())
      .catch((error) => {
        console.error('[dcs] чистка журнала согласий не удалась', error);
      });
    // Почтовый retention: очередь не должна расти вечно, а токены — жить
    // после TTL, даже если процесс не перезапускали.
    void import('./lib/mail/tokens')
      .then(({ pruneEmailTokens }) => pruneEmailTokens())
      .catch((error) => {
        console.error('[dcs] чистка email-токенов не удалась', error);
      });
    void import('./lib/mail/outbox')
      .then(({ cleanupMailStorage }) => cleanupMailStorage())
      .catch((error) => {
        console.error('[dcs] чистка почтового каталога не удалась', error);
      });
  };

  const timer = setInterval(sweep, TRASH_SWEEP_INTERVAL_MS);
  // Таймер не должен держать процесс живым в тестах и CLI-скриптах.
  if (typeof timer.unref === 'function') timer.unref();
}
