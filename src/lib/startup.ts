import {
  normalizeAllCharacters,
  type NormalizeCharactersReport,
} from '@/lib/characters';
import {
  pruneAccountReservations,
  rebuildAccountReservations,
} from '@/lib/identity';
import { logError, logFailure, logInfo, logWarn, writeHuman } from '@/lib/log';
import {
  cleanupMailStorage,
  pruneEmailTokens,
  rebuildEmailIndex,
} from '@/lib/mail';
import {
  getDataDir,
  holdInstanceLock,
  InstanceLockError,
  type InstanceLockHandle,
} from '@/lib/storage';

import { ensureServiceAdmin, type ServiceAdminReport } from './admin-bootstrap';
import { assertDataBaseline, DataBaselineError } from './data-baseline';
import { parseBooleanFlag } from './env';
import {
  hashLegacyRecoveryPhrases,
  type HashLegacyPhrasesReport,
} from './identity';
import { sweepPartyRecords, type PartySweepReport } from './parties/sweep';
import { cleanupExpiredTrash, type TrashCleanupReport } from './trash';
import { rebuildLoginIndex } from './user-index';
import {
  normalizeUserProfiles,
  type NormalizeProfilesReport,
} from './user-schema';

/**
 * ─── LANDMARK: STARTUP MAINTENANCE ─────────────────────────────────────────
 * Единая точка «приведения данных в порядок» при старте/перезапуске сервера.
 * Вызывается из `src/instrumentation.ts` (Next.js `register()`), то есть один
 * раз на процесс, до обслуживания запросов.
 *
 * Шаги:
 *   0. preflight версий данных (data-baseline): профили, листы, сцены и столы
 *      в рабочих и `.trash`-каталогах должны быть на текущей версии схемы;
 *      иначе старт прерывается до любых чтений/записи — см.
 *      `data-baseline/preflight.ts`;
 *   1. проверить шаблон всех `users/<uid>/user.json` текущей версии и
 *      дописать недостающие поля (роль, блокировка, даты) — см. user-schema.ts;
 *      профили другой версии не нормализуются и не переписываются;
 *   2. нормализовать `users/<uid>/characters/*.json` до character schema v1:
 *      старые DH-пророчества sentence → стабильные ID (character-schema.ts);
 *   3. пересобрать производный индекс `index/logins.json`;
 *   4. если активного администратора нет — создать служебный аккаунт и
 *      вывести сгенерированный пароль в консоль + файл; это единственный
 *      не-JSON вывод приложения (человекочитаемый баннер, см. `writeAdminBanner`),
 *      остальные отчёты — структурированные события `startup.*`;
 *   5. перевести открытые recovery-фразы в хэши: копия `user.json` не должна
 *      выдавать фразу восстановления (см. security/phrase.ts);
 *   6. удалить просроченные записи корзины и тени аккаунтов (trash.ts).
 *
 * Ошибки шагов нормализации не пробрасываются: сервер должен подняться даже
 * с частично битым data-dir. Все проблемы уходят в лог и в отчёт (его
 * используют тесты). Исключение — preflight baseline: несовместимые данные
 * останавливают старт, потому что maintenance читает старые сцены/столы и
 * отправляет их в карантин, а профили/листы — в нормализацию.
 */

export interface StartupReport {
  dataDir: string;
  profiles: NormalizeProfilesReport | null;
  characters: NormalizeCharactersReport | null;
  phrases: HashLegacyPhrasesReport | null;
  admin: ServiceAdminReport | null;
  trash: TrashCleanupReport | null;
  /** Уборка `data/parties`: висячие гранты и истёкшие инвайты. */
  parties: PartySweepReport | null;
  emails: number | null;
  mailTokens: number | null;
  mailCleanup: { removed: number; events: number } | null;
  errors: string[];
}

let cachedDataDir = '';
let cachedReport: StartupReport | null = null;

function logProfileReport(report: NormalizeProfilesReport): void {
  logInfo('startup.profiles.checked', {
    total: report.total,
    updated: report.updated,
  });
  for (const issue of report.issues) {
    logWarn('startup.profiles.issue', { issue });
  }
}

function logCharacterReport(report: NormalizeCharactersReport): void {
  logInfo('startup.characters.checked', {
    total: report.total,
    updated: report.updated,
  });
  for (const issue of report.issues) {
    logWarn('startup.characters.issue', { issue });
  }
}

/**
 * Одноразовый баннер учётных данных первого администратора — единственный
 * не-JSON вывод приложения. Пароль нельзя передавать в `logEvent`: он попал бы
 * в journald/агрегатор полем и мог быть отредактирован. Поэтому баннер пишется
 * напрямую в stdout (`writeHuman`), а JSON-событие `startup.admin.created`
 * получает только логин и путь к файлу.
 */
function writeAdminBanner(report: ServiceAdminReport): void {
  const lines = [
    '',
    '┌──────────────────────────────────────────────────────────────┐',
    '│ Создан служебный администратор Digital Character Sheets      │',
    '├──────────────────────────────────────────────────────────────┤',
    `│ Логин:    ${report.username}`,
    `│ Пароль:   ${report.password}`,
    '│ Админка:  /admin',
  ];
  if (report.credentialsFile) {
    lines.push(`│ Файл:     ${report.credentialsFile}`);
  }
  lines.push(
    '│ Смените пароль после первого входа.                          │',
    '└──────────────────────────────────────────────────────────────┘',
    '',
  );
  writeHuman(`${lines.join('\n')}\n`);
}

function logAdminReport(report: ServiceAdminReport): void {
  if (!report.created) {
    if (report.error) {
      logError('startup.admin.failed', { error: report.error });
    } else {
      logInfo('startup.admin.ready');
    }
    return;
  }

  const created = {
    username: report.username,
    ...(report.credentialsFile
      ? { credentialsFile: report.credentialsFile }
      : {}),
  };

  // Креды уже в файле, а лаунчер показывает их сам из .initial-admin.txt:
  // пароль в stdout осел бы в <data-dir>/logs/server.log. Подавляем блок
  // только при включённом DCS_QUIET_ADMIN_CREDS (1/true/on/yes) и успешной
  // записи файла; без файла (read-only data-dir) пароль остаётся
  // единственным путём в /admin.
  if (
    parseBooleanFlag(process.env.DCS_QUIET_ADMIN_CREDS, false) &&
    report.credentialsFile
  ) {
    logInfo('startup.admin.created', created);
    return;
  }

  // Пароль печатаем в консоль: файл мог не записаться (read-only data-dir),
  // а без пароля первый вход в /admin невозможен.
  logInfo('startup.admin.created', created);
  writeAdminBanner(report);
}

/**
 * Выполнить стартовую проверку. Повторный вызов в том же процессе и с тем же
 * `DCS_DATA_DIR` ничего не делает (кэш), `force: true` — для тестов.
 */
export async function runStartupMaintenance(
  options: { force?: boolean } = {},
): Promise<StartupReport> {
  // Один процесс на data-dir: локи и кэш чтения координаты внутри процесса,
  // второй экземпляр на одном каталоге писал бы по устаревшим снимкам.
  // Занятый каталог — отказ стартовать, а не тихая работа поверх соседа.
  let lock: InstanceLockHandle;
  try {
    lock = await holdInstanceLock();
  } catch (error) {
    if (error instanceof InstanceLockError) {
      logFailure('startup.instance_lock.failed', error);
      process.exit(1);
    }
    throw error;
  }

  const dataDir = getDataDir();
  if (!options.force && cachedReport && cachedDataDir === dataDir) {
    return cachedReport;
  }

  // Preflight — до maintenance: старые сцены/столы иначе ушли бы в карантин
  // при первом чтении, а профили/листы — в нормализацию. Ошибку не глотаем:
  // без baseline сервер не стартует (instrumentation завершает процесс).
  try {
    await assertDataBaseline({ dataDir });
  } catch (error) {
    // Старт не состоится — не держим каталог залоченным до выхода процесса:
    // иначе оператор не сможет сразу запустить `data:upgrade --apply` или
    // повторный старт из теста/обёртки, перехватившей ошибку.
    try {
      await lock.release();
    } catch {
      /* лок уже снят или чужой — важнее исходная ошибка preflight */
    }
    if (error instanceof DataBaselineError) {
      // Полный текст с путями и командами data:upgrade остаётся в
      // `error.message`; поле `dataDir` помогает фильтровать журнал.
      logFailure('startup.preflight.blocked', error, { dataDir });
    } else {
      logFailure('startup.preflight.failed', error, { dataDir });
    }
    throw error;
  }

  const report: StartupReport = {
    dataDir,
    profiles: null,
    characters: null,
    phrases: null,
    admin: null,
    trash: null,
    parties: null,
    emails: null,
    mailTokens: null,
    mailCleanup: null,
    errors: [],
  };

  try {
    report.profiles = await normalizeUserProfiles();
    logProfileReport(report.profiles);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`profile normalization failed: ${message}`);
    logFailure('startup.profiles.failed', error);
  }

  try {
    report.characters = await normalizeAllCharacters();
    logCharacterReport(report.characters);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`character normalization failed: ${message}`);
    logFailure('startup.characters.failed', error);
  }

  // Столы: каскады могли не дойти до конца (сбой посреди удаления листа,
  // ручная правка), поэтому на старте снимаем висячие гранты и просроченные
  // инвайты. Шаг идемпотентен и версию стола не двигает.
  try {
    report.parties = await sweepPartyRecords();
    if (
      report.parties.expiredInvites > 0 ||
      report.parties.prunedNamedInvites > 0 ||
      report.parties.issues.length > 0
    ) {
      logInfo('startup.parties.checked', {
        expiredInvites: report.parties.expiredInvites,
        prunedNamedInvites: report.parties.prunedNamedInvites,
        total: report.parties.parties,
      });
      for (const issue of report.parties.issues) {
        logWarn('startup.parties.issue', { issue });
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`party sweep failed: ${message}`);
    logFailure('startup.parties.failed', error);
  }

  try {
    await rebuildLoginIndex();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`login index rebuild failed: ${message}`);
    logFailure('startup.login_index.failed', error);
  }

  try {
    const { index, issues } = await rebuildEmailIndex();
    report.emails = Object.keys(index.emails).length;
    for (const issue of issues) logWarn('startup.email_index.issue', { issue });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`email index rebuild failed: ${message}`);
    logFailure('startup.email_index.failed', error);
  }

  // Резервы логинов/почты нужны до создания служебного админа: занятый
  // логин удалённого аккаунта не должен достаться новому.
  try {
    await rebuildAccountReservations();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`account reservations rebuild failed: ${message}`);
    logFailure('startup.reservations.failed', error);
  }

  try {
    report.mailTokens = await pruneEmailTokens();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`email token prune failed: ${message}`);
    logFailure('startup.mail_tokens.failed', error);
  }

  try {
    report.mailCleanup = await cleanupMailStorage();
    if (report.mailCleanup.removed > 0 || report.mailCleanup.events > 0) {
      logInfo('startup.mail_retention', {
        events: report.mailCleanup.events,
        files: report.mailCleanup.removed,
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`mail cleanup failed: ${message}`);
    logFailure('startup.mail_cleanup.failed', error);
  }

  try {
    report.admin = await ensureServiceAdmin();
    logAdminReport(report.admin);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`admin bootstrap failed: ${message}`);
    logFailure('startup.admin_bootstrap.failed', error);
  }

  try {
    report.phrases = await hashLegacyRecoveryPhrases();
    if (report.phrases.updated > 0) {
      logInfo('startup.recovery_phrases.migrated', {
        updated: report.phrases.updated,
      });
    }
    for (const issue of report.phrases.issues) {
      logWarn('startup.recovery_phrases.issue', { issue });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`recovery phrase migration failed: ${message}`);
    logFailure('startup.recovery_phrases.failed', error);
  }

  try {
    report.trash = await cleanupExpiredTrash({ force: true });
    if (report.trash.characters > 0 || report.trash.accounts > 0) {
      logInfo('startup.trash.cleaned', {
        accounts: report.trash.accounts,
        characters: report.trash.characters,
      });
    }
    for (const issue of report.trash.errors) {
      logWarn('startup.trash.issue', { issue });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`trash cleanup failed: ${message}`);
    logFailure('startup.trash.failed', error);
  }

  // Очистка корзины могла удалить каталоги — убираем мёртвые резервы.
  try {
    await pruneAccountReservations();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(`account reservations prune failed: ${message}`);
    logFailure('startup.reservations_prune.failed', error);
  }

  cachedDataDir = dataDir;
  cachedReport = report;
  return report;
}
