import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { logWarn } from './log';

/**
 * ─── LANDMARK: INSTANCE CONFIG ──────────────────────────────────────────────
 * Настройки инстанса, которые нельзя держать в коде: имя, юридические тексты
 * и реквизиты оператора, адреса dev-стендов. Файл `dcs.config.json` лежит в
 * корне рабочей копии, но не отслеживается git: шаблон без секретов —
 * `dcs.config.example.json`, поэтому у self-hosted инстанса свои значения без
 * правки исходников.
 *
 * Что здесь НЕ живёт: переключатели, которые меняются из админки на живом
 * сайте (регистрация, обслуживание, ограничение входа). Они в data-dir
 * (`src/lib/site-settings.ts`): конфиг-файл читается один раз на процесс, а
 * тумблер в админке обязан действовать сразу.
 *
 * Порядок разрешения значений:
 *   1. встроенные значения по умолчанию (работает без файла вообще);
 *   2. `dcs.config.json` (или файл из `DCS_CONFIG_PATH`);
 *   3. переменная `DCS_CONFIG` — JSON, накладывается поверх файла.
 *
 * Блок `mail` — опция инстанса, а не миграция: `enabled=false` по умолчанию,
 * конфиг без этого блока означает «почта выключена», переключение требует
 * перезапуска процесса. SMTP-пароль живёт только в этом файле и не
 * дублируется в env или data-dir.
 *
 * Модуль обязан оставаться чистым Node: его импортирует `next.config.ts`,
 * который исполняется до сборки приложения.
 */

const operatorSchema = z.object({
  /** ФИО оператора ПДн. Пусто — политика печатает «по запросу». */
  name: z.string().default(''),
  /** Адрес для корреспонденции (не обязательно домашний). */
  postalAddress: z.string().default(''),
  contactEmail: z.string().default('ruslan@thfree.ru'),
  /** Номер записи в реестре операторов РКН. */
  registryNumber: z.string().default(''),
});

/**
 * Submission владельца. Пустые поля допустимы, пока `mail.enabled=false`:
 * готовность проверяет почтовый модуль, чтобы неполный конфиг не ронял старт.
 */
const mailSmtpSchema = z
  .object({
    host: z.string().default(''),
    port: z.number().int().min(1).max(65535).default(587),
    secure: z.boolean().default(false),
    user: z.string().default(''),
    password: z.string().default(''),
    /** Путь к CA-бандлу для приватного или тестового сертификата. */
    caFile: z.string().default(''),
  })
  .default(() => ({
    host: '',
    port: 587,
    secure: false,
    user: '',
    password: '',
    caFile: '',
  }));

/**
 * Почта включается конфигом, а не миграцией. `transport=file` пишет `.eml`
 * и разрешён только вне production — это проверяет почтовый модуль, а не
 * схема: конфиг с `file` не должен ронять старт.
 */
const mailSchema = z
  .object({
    enabled: z.boolean().default(false),
    transport: z.enum(['smtp', 'file']).default('smtp'),
    from: z.string().default(''),
    bounceTo: z.string().default(''),
    ratePerMinute: z.number().int().min(1).default(30),
    smtp: mailSmtpSchema,
  })
  .default(() => ({
    enabled: false,
    transport: 'smtp' as const,
    from: '',
    bounceTo: '',
    ratePerMinute: 30,
    smtp: {
      host: '',
      port: 587,
      secure: false,
      user: '',
      password: '',
      caFile: '',
    },
  }));

export const instanceConfigSchema = z
  .object({
    instance: z
      .object({
        publicName: z.string().default('Digital Character Sheets'),
        /** Канонический https-URL для ссылок в письмах; пусто — почта не готова. */
        publicUrl: z.string().default(''),
      })
      .default(() => ({
        publicName: 'Digital Character Sheets',
        publicUrl: '',
      })),
    legal: z
      .object({
        privacy: z
          .object({ enabled: z.boolean().default(true) })
          .default(() => ({ enabled: true })),
        terms: z
          .object({ enabled: z.boolean().default(false) })
          .default(() => ({ enabled: false })),
        operator: operatorSchema.default(() => ({
          name: '',
          postalAddress: '',
          contactEmail: 'ruslan@thfree.ru',
          registryNumber: '',
        })),
        /** Минимальный возраст по политике; текст и гейт используют одно число. */
        ageMinimum: z.number().int().min(0).max(21).default(16),
      })
      .default(() => ({
        privacy: { enabled: true },
        terms: { enabled: false },
        operator: {
          name: '',
          postalAddress: '',
          contactEmail: 'ruslan@thfree.ru',
          registryNumber: '',
        },
        ageMinimum: 16,
      })),
    hosting: z
      .object({
        provider: z.string().default(''),
        country: z.string().default('RU'),
      })
      .default(() => ({ provider: '', country: 'RU' })),
    dev: z
      .object({
        /** Хосты, которым Next разрешает dev-запросы (HMR, server actions). */
        allowedOrigins: z.array(z.string()).default([]),
      })
      .default(() => ({ allowedOrigins: [] })),
    // Публичная витрина и демо-доступ — свойство инстанса, а не живой
    // тумблер: значения читаются один раз на процесс вместе с конфигом.
    showcase: z
      .object({
        /** Показывать публичную презентацию на `/` и `/showcase`. */
        presentation: z.boolean().default(false),
        /** Разрешить `/demo` и гостевой `/new`. */
        demo: z.boolean().default(false),
      })
      .default(() => ({ presentation: false, demo: false })),
    mail: mailSchema,
  })
  .superRefine((config, ctx) => {
    // Условия использования ссылаются на политику как на договор, а при
    // выключенной политике согласие с ними молча не проверяется: /terms
    // остался бы доступен, но регистрация его не спрашивала бы. Такой
    // полурежим не даёт оператору никаких гарантий, поэтому запрещаем его
    // на старте, а не оставляем «на усмотрение» текста условий.
    if (!config.legal.privacy.enabled && config.legal.terms.enabled) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['legal', 'terms', 'enabled'],
        message:
          'terms.enabled=true несовместим с privacy.enabled=false: условия использования не проверяются без политики конфиденциальности. Включите политику или выключите условия.',
      });
    }
  });

export type InstanceConfig = z.infer<typeof instanceConfigSchema>;

const DEFAULTS: InstanceConfig = {
  instance: { publicName: 'Digital Character Sheets', publicUrl: '' },
  legal: {
    privacy: { enabled: true },
    terms: { enabled: false },
    operator: {
      name: '',
      postalAddress: '',
      contactEmail: 'ruslan@thfree.ru',
      registryNumber: '',
    },
    ageMinimum: 16,
  },
  hosting: { provider: '', country: 'RU' },
  dev: { allowedOrigins: [] },
  showcase: { presentation: false, demo: false },
  mail: {
    enabled: false,
    transport: 'smtp',
    from: '',
    bounceTo: '',
    ratePerMinute: 30,
    smtp: {
      host: '',
      port: 587,
      secure: false,
      user: '',
      password: '',
      caFile: '',
    },
  },
};

/** Глубокое слияние объектов; массивы заменяются целиком, а не склеиваются. */
function merge(base: unknown, patch: unknown): unknown {
  if (
    typeof base !== 'object' ||
    base === null ||
    Array.isArray(base) ||
    typeof patch !== 'object' ||
    patch === null ||
    Array.isArray(patch)
  ) {
    return patch === undefined ? base : patch;
  }
  const result: Record<string, unknown> = {
    ...(base as Record<string, unknown>),
  };
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    result[key] = merge(result[key], value);
  }
  return result;
}

function readConfigFile(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return {};
    // Битый конфиг — не повод молча стартовать с другими значениями:
    // юридические тексты и реквизиты оператора не должны подменяться.
    throw new Error(`dcs.config.json: ${(error as Error).message}`);
  }
}

/** Путь к файлу настроек: `DCS_CONFIG_PATH` или `dcs.config.json` в корне. */
function configFilePath(): string {
  return (
    process.env.DCS_CONFIG_PATH?.trim() ||
    path.join(process.cwd(), 'dcs.config.json')
  );
}

type SchemaWithShape = {
  shape?: Record<string, z.ZodTypeAny>;
  unwrap?: () => unknown;
  removeDefault?: () => unknown;
};

/**
 * Добраться до `shape` объекта через обёртки `default()`/`optional()`:
 * неизвестный ключ нужно искать на каждом уровне вложенности, а не только в
 * корне конфига.
 */
function objectShape(
  schema: z.ZodTypeAny,
): Record<string, z.ZodTypeAny> | null {
  let current: unknown = schema;
  for (let depth = 0; depth < 8; depth += 1) {
    if (typeof current !== 'object' || current === null) return null;
    const candidate = current as SchemaWithShape;
    if (candidate.shape) return candidate.shape;
    if (typeof candidate.unwrap === 'function') {
      current = candidate.unwrap();
      continue;
    }
    if (typeof candidate.removeDefault === 'function') {
      current = candidate.removeDefault();
      continue;
    }
    return null;
  }
  return null;
}

function collectUnknownKeys(
  schema: z.ZodTypeAny,
  value: unknown,
  prefix: string,
  out: string[],
): void {
  const shape = objectShape(schema);
  if (
    !shape ||
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    // `$comment` — пояснение в шаблоне и скопированном конфиге, не настройка.
    if (key === '$comment') continue;
    if (!(key in shape)) {
      out.push(path);
      continue;
    }
    collectUnknownKeys(shape[key]!, child, path, out);
  }
}

/**
 * Лишние ключи конфига (включая вложенные) — например, опечатка
 * `mail.smtp.hostt`. Схема читает файл мягко, чтобы не ломать существующие
 * установки, но предупреждение `config.unknown_keys` не даёт ключу исчезнуть
 * молча.
 */
function unknownConfigKeys(raw: unknown): string[] {
  const out: string[] = [];
  collectUnknownKeys(instanceConfigSchema, raw, '', out);
  return out.sort();
}

/**
 * Прочитать настройки. Ошибка валидации — исключение с перечнем полей:
 * тихо подставлять значения по умолчанию там, где ошибка в реквизитах
 * оператора, опаснее падения.
 */
export function loadInstanceConfig(): InstanceConfig {
  let raw: unknown = DEFAULTS;

  const fromFile = readConfigFile(configFilePath());
  raw = merge(raw, fromFile);

  const inline = process.env.DCS_CONFIG?.trim();
  if (inline) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(inline);
    } catch (error) {
      throw new Error(
        `DCS_CONFIG: невалидный JSON (${(error as Error).message})`,
      );
    }
    raw = merge(raw, parsed);
  }

  const result = instanceConfigSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new Error(`dcs.config.json: ${issues}`);
  }
  const unknown = unknownConfigKeys(raw);
  if (unknown.length > 0) {
    logWarn('config.unknown_keys', { keys: unknown });
  }
  return result.data;
}

let cached: InstanceConfig | null = null;

/**
 * Настройки текущего процесса. Кэш нужен, чтобы не читать файл на каждый
 * запрос; `fresh: true` читает заново (тесты и диагностика).
 */
export function getInstanceConfig(
  options: { fresh?: boolean } = {},
): InstanceConfig {
  if (options.fresh) cached = loadInstanceConfig();
  if (!cached) cached = loadInstanceConfig();
  return cached;
}
