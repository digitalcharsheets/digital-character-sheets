import { z } from 'zod';

import { logWarn } from './log';

/**
 * ─── LANDMARK: RUNTIME ENV ──────────────────────────────────────────────────
 * Единая схема `DCS_*` для серверного процесса. Значения по умолчанию и
 * поведение остаются в модулях-потребителях (data-dir, session, history,
 * mail), но форма проверяется здесь и вызывается из `instrumentation.ts` на
 * старте: опечатка в `DCS_HISTORY_MAX_BYTES=2MB` должна падать сразу, а не
 * превращаться в тихий default при первом запросе.
 *
 * Переменные deploy/CI (`DCS_PROD_*`, `DCS_BACKUP_*`, `DCS_RELEASE_*`,
 * `DCS_LIB_DIR`, `DCS_LEGAL_MARKERS`) сюда не входят: их читают shell-скрипты,
 * а не приложение. `DCS_TOTP_KEY` дополнительно проверяется
 * `validateTotpKeyConfig()` (тот же контракт 32 байта base64).
 *
 * Неизвестное имя `DCS_*` (типичная опечатка `DCS_DATA_DIRR`) не может
 * проверяться zod-схемой: в `process.env` живут и переменные скриптов. Поэтому
 * `validateRuntimeEnv` отдельно перечисляет такие имена в предупреждении
 * `env.unknown_dcs`: опечатка больше не проходит молча.
 */

/**
 * Логические флаги оператора: `0/1`, `true/false`, `on/off`, `yes/no`.
 * Разбор общий для схемы и рантайм-резолверов, чтобы `off`/`no`/`false `
 * действительно выключали флаг, а не оставляли его включённым.
 */
const BOOLEAN_ON = new Set(['1', 'true', 'on', 'yes']);
const BOOLEAN_OFF = new Set(['0', 'false', 'off', 'no']);

/** Разобрать логический флаг; неизвестное значение даёт `fallback`. */
export function parseBooleanFlag(
  value: string | undefined,
  fallback: boolean,
): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === '') return fallback;
  if (BOOLEAN_ON.has(normalized)) return true;
  if (BOOLEAN_OFF.has(normalized)) return false;
  return fallback;
}

const optionalBooleanFlag = z.preprocess(
  (value) =>
    typeof value === 'string'
      ? value.trim() === ''
        ? undefined
        : value.trim().toLowerCase()
      : value,
  z
    .enum(['0', '1', 'true', 'false', 'on', 'off', 'yes', 'no'])
    .transform((value) => BOOLEAN_ON.has(value))
    .optional(),
);

const optionalString = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  z.string().min(1).optional(),
);

const optionalFlag = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  z.enum(['0', '1']).optional(),
);

/**
 * Режим определения IP клиента: `proxy` — клиент приходит через доверенный
 * прокси (публичный деплой), `local` — подключается напрямую, без прокси.
 */
export type EdgeMode = 'proxy' | 'local';

const optionalEdgeMode = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  z.enum(['proxy', 'local']).optional(),
);

const optionalPositiveInteger = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  z.coerce.number().int().positive().optional(),
);

/**
 * Порог watchdog'а памяти по умолчанию. Он только логирует: жёсткий предел
 * задаёт cgroup/systemd, а не приложение — при OOM-kill процесс перезапускает
 * супервизор.
 *
 * 640 MiB откалибровано по soak-прогону: рабочий набор держится в 550–620 MiB,
 * поэтому прежние 512 MiB давали ложные предупреждения в штатной нагрузке.
 * Порог остаётся ниже `MemoryHigh=768M` шаблона юнита: сигнал приходит до
 * троттлинга cgroup, а не одновременно с ним. Меняя шаблон юнита, держите
 * `DCS_MEMORY_WARN_BYTES` ниже `MemoryHigh`.
 */
const MEMORY_WARN_BYTES_DEFAULT = 640 * 1024 * 1024;

/**
 * Порог свободного места для `/api/health`, по умолчанию 64 MiB. Ниже него
 * health отвечает `503` с `checks.disk: "low"`, чтобы пробник успел
 * предупредить до ENOSPC: запись листа и журналов падает уже после того, как
 * место кончилось. Порог намеренно небольшой — это сигнал «пора чистить
 * диск/бэкапы», а не квота; оператор может поднять его через
 * `DCS_MIN_FREE_BYTES`. Считаем `bavail` (доступно процессу), а не `bfree`
 * (включает резерв root), — иначе на tiny-ФС порог врёт.
 */
export const MIN_FREE_BYTES_DEFAULT = 64 * 1024 * 1024;

const gitCommit = optionalString.refine(
  (value) => value === undefined || /^[0-9a-f]{7,64}$/i.test(value),
  'DCS_GIT_COMMIT: ожидается hex-коммит длиной 7–64 символа',
);

const publicUrl = optionalString.refine((value) => {
  if (value === undefined) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}, 'DCS_PUBLIC_URL: ожидается абсолютный http(s)-URL');

const totpKey = optionalString.refine(
  (value) => value === undefined || Buffer.from(value, 'base64').length === 32,
  'DCS_TOTP_KEY: ожидается 32 байта в base64',
);

const inviteKey = optionalString.refine(
  (value) => value === undefined || Buffer.from(value, 'base64').length === 32,
  'DCS_INVITE_KEY: ожидается 32 байта в base64',
);

const inlineConfig = optionalString.refine((value) => {
  if (value === undefined) return true;
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
}, 'DCS_CONFIG: ожидается валидный JSON');

export const runtimeEnvSchema = z
  .object({
    DCS_DATA_DIR: optionalString,
    DCS_CONTENT_DIR: optionalString,
    DCS_SESSION_SECRET: optionalString,
    DCS_TOTP_KEY: totpKey,
    DCS_INVITE_KEY: inviteKey,
    DCS_COOKIE_SECURE: optionalFlag,
    DCS_COOKIE_INSECURE: optionalFlag,
    DCS_LAN: optionalFlag,
    DCS_EDGE: optionalEdgeMode,
    DCS_HISTORY_MAX_BYTES: optionalPositiveInteger,
    DCS_MEMORY_WARN_BYTES: optionalPositiveInteger,
    DCS_MIN_FREE_BYTES: optionalPositiveInteger,
    DCS_LIVE_MAX_TOTAL: optionalPositiveInteger,
    DCS_LIVE_MAX_PER_IP: optionalPositiveInteger,
    DCS_LIVE_MAX_PER_USER: optionalPositiveInteger,
    DCS_LIVE_MAX_PER_PARTY: optionalPositiveInteger,
    DCS_LIVE_MAX_PER_TOKEN: optionalPositiveInteger,
    DCS_SERVER_DERIVE: optionalBooleanFlag,
    DCS_QUIET_ADMIN_CREDS: optionalBooleanFlag,
    DCS_CONNECT_URL: optionalString,
    DCS_PUBLIC_URL: publicUrl,
    DCS_ADMIN_USERNAME: optionalString,
    DCS_GIT_COMMIT: gitCommit,
    DCS_GIT_BRANCH: optionalString,
    DCS_BUILD_DATE: optionalString,
    DCS_CONFIG: inlineConfig,
    DCS_CONFIG_PATH: optionalString,
  })
  .superRefine((env, ctx) => {
    if (env.DCS_COOKIE_SECURE === '1' && env.DCS_COOKIE_INSECURE === '1') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DCS_COOKIE_INSECURE'],
        message:
          'DCS_COOKIE_SECURE=1 и DCS_COOKIE_INSECURE=1 взаимоисключающие',
      });
    }
    // По HTTP браузер не отправит Secure-cookie: LAN-режим и явный Secure
    // означают взаимоисключающие ожидания, лучше упасть на старте.
    if (env.DCS_LAN === '1' && env.DCS_COOKIE_SECURE === '1') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DCS_COOKIE_SECURE'],
        message:
          'DCS_LAN=1 и DCS_COOKIE_SECURE=1 взаимоисключающие: LAN-режим работает по HTTP, поэтому браузер не отправит Secure-cookie',
      });
    }
  });

export type RuntimeEnv = z.infer<typeof runtimeEnvSchema>;

/**
 * `DCS_*`, которые читают не приложение, а shell-скрипты, лаунчер, сборка,
 * тесты и CI. Они законно могут оказаться в окружении процесса (systemd
 * `EnvironmentFile`, адаптер verify, запуск из-под лаунчера), поэтому
 * предупреждение `env.unknown_dcs` их не касается.
 */
const KNOWN_NON_RUNTIME_ENV = new Set([
  'DCS_ALERT_WEBHOOK',
  'DCS_APP_DIR',
  'DCS_AUTO_UPGRADE',
  'DCS_BRANCH',
  'DCS_DEV_SELF_COPY',
  'DCS_FAKE_RENAME_CODE',
  'DCS_HOST',
  'DCS_LAN_EDGE_SHIM',
  'DCS_LAN_TEST_IP',
  'DCS_LIB_DIR',
  'DCS_LOG_DIR',
  'DCS_LOOP_DELAY_FILE',
  'DCS_MAKENSIS',
  'DCS_NODE',
  'DCS_NPM_CACHE',
  'DCS_PORT',
  'DCS_PROBE_STATE_FILE',
  'DCS_READY_TIMEOUT',
  'DCS_REPO_URL',
  'DCS_RESTORE_PORT',
  'DCS_SCREEN',
  'DCS_SCREENDIR',
  'DCS_SECRETS_DIR',
  'DCS_SIGN_CMD',
  'DCS_VERIFY_LOG_DIR',
]);

/** Семейства переменных скриптов/стендов/тестов: приложению они не адресованы. */
const KNOWN_NON_RUNTIME_ENV_PREFIXES = [
  'DCS_BACKUP_',
  'DCS_DEMO_',
  'DCS_FIXTURE_',
  'DCS_HEALTH_',
  'DCS_LEGAL_',
  'DCS_PERF_',
  'DCS_PROD_',
  'DCS_RELEASE_',
  'DCS_REMOTE_',
  'DCS_STAND_',
  'DCS_VISUAL_',
  'DCS_VLM_',
];

const RUNTIME_ENV_KEYS = new Set(Object.keys(runtimeEnvSchema.shape));

/**
 * Имена `DCS_*` из окружения, которых нет ни в схеме, ни в списке переменных
 * скриптов. Типичный случай — опечатка (`DCS_DATA_DIRR`, `DCS_LAN_` вместо
 * `DCS_LAN`); их перечисляет предупреждение на старте, а не тишина.
 */
function unknownRuntimeEnvNames(
  source: RuntimeEnvSource = process.env,
): string[] {
  return Object.keys(source)
    .filter((name) => name.startsWith('DCS_'))
    .filter((name) => !RUNTIME_ENV_KEYS.has(name))
    .filter(
      (name) =>
        !KNOWN_NON_RUNTIME_ENV.has(name) &&
        !KNOWN_NON_RUNTIME_ENV_PREFIXES.some((prefix) =>
          name.startsWith(prefix),
        ),
    )
    .sort();
}

/** Источник значений: `process.env`, тестовая карта или systemd-окружение. */
export type RuntimeEnvSource = Record<string, string | undefined>;

function isEdgeMode(value: string | undefined): value is EdgeMode {
  return value === 'proxy' || value === 'local';
}

/**
 * Эффективный режим edge. Явный `DCS_EDGE` важнее LAN-умолчания: оператор
 * может включить LAN за HTTPS-прокси (nginx/Tailscale) и оставить `proxy`.
 * Без явного значения `DCS_LAN=1` означает прямой HTTP, то есть `local`.
 *
 * Значение вне `proxy|local` явным не считается: на старте его отсекает
 * `validateRuntimeEnv`, а резолвер не бросает из рантайм-пути (лимиты).
 */
export function resolveEdgeMode(
  source: RuntimeEnvSource = process.env,
): EdgeMode {
  if (isEdgeMode(source.DCS_EDGE)) return source.DCS_EDGE;
  return source.DCS_LAN === '1' ? 'local' : 'proxy';
}

export class EnvConfigError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Некорректная конфигурация окружения:\n${issues.join('\n')}`);
    this.name = 'EnvConfigError';
    this.issues = issues;
  }
}

function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.join('.') || '(env)';
    return `${path}: ${issue.message}`;
  });
}

/** Разобрать окружение без побочных эффектов (тесты, диагностика). */
export function parseRuntimeEnv(
  source: RuntimeEnvSource = process.env,
): RuntimeEnv {
  const result = runtimeEnvSchema.safeParse(source);
  if (!result.success) throw new EnvConfigError(formatIssues(result.error));
  return result.data;
}

/**
 * Стартовая проверка: бросить `EnvConfigError`, если форма env битая, и
 * предупредить о неизвестных `DCS_*` (опечатка в имени иначе игнорируется
 * молча). Предупреждение не роняет старт: в окружении бывают переменные
 * скриптов и внешних обёрток.
 */
export function validateRuntimeEnv(
  source: RuntimeEnvSource = process.env,
): void {
  parseRuntimeEnv(source);
  const unknown = unknownRuntimeEnvNames(source);
  if (unknown.length > 0) logWarn('env.unknown_dcs', { names: unknown });
}

/**
 * Порог watchdog'а памяти. Разбираем только одну переменную: watchdog не
 * должен зависеть от того, вызывали ли `validateRuntimeEnv` в этом процессе
 * (тесты и CLI-скрипты), а опечатка всё равно ловится на старте сервера.
 */
export function getMemoryWarnBytes(
  source: RuntimeEnvSource = process.env,
): number {
  return (
    parseRuntimeEnv({ DCS_MEMORY_WARN_BYTES: source.DCS_MEMORY_WARN_BYTES })
      .DCS_MEMORY_WARN_BYTES ?? MEMORY_WARN_BYTES_DEFAULT
  );
}

/**
 * Порог свободного места для `/api/health`. Как и watchdog памяти, разбираем
 * одну переменную: health не должен зависеть от того, вызывали ли
 * `validateRuntimeEnv` в этом процессе; опечатку всё равно ловит старт сервера.
 * Ошибку разбора health обрабатывает сам и откатывается к дефолту, чтобы
 * проба не превращалась в 500.
 */
export function getMinFreeBytes(
  source: RuntimeEnvSource = process.env,
): number {
  return (
    parseRuntimeEnv({ DCS_MIN_FREE_BYTES: source.DCS_MIN_FREE_BYTES })
      .DCS_MIN_FREE_BYTES ?? MIN_FREE_BYTES_DEFAULT
  );
}
