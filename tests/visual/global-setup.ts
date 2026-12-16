import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import type { FullConfig } from '@playwright/test';

import { PRIVACY_VERSION } from '../../src/lib/legal/privacy';
import { TERMS_VERSION } from '../../src/lib/legal/terms';
import { VISUAL_RECOVERY_PHRASE } from './fixtures';
import { FIXTURE_INVITE_CREATED_AT, fixtureInvite } from './invite-fixture';
import {
  STATE_FILE,
  type VisualAccount,
  type VisualStateFile,
  type VisualUser,
} from './state';

/**
 * Один раз на прогон:
 *   1. проверяет, что сервер отвечает;
 *   2. находит фикстуры игр перебором `src/games/<id>/tests/fixtures/visual.ts`;
 *   3. сеет аккаунты: canonical `visual-tests` (для снимков, где виден логин)
 *      и по одному аккаунту на пару «проект × воркер»;
 *   4. в каждом аккаунте удаляет старые листы и создаёт по свежему листу на
 *      каждую найденную игру — данные параллельных проектов не пересекаются;
 *   5. пишет аккаунты и id персонажей в `.visual-state.json`.
 *
 * Изоляция по паре «проект × воркер», а не только по воркеру: `workerIndex`
 * уникален внутри проекта, поэтому `desktop` и `mobile` с одним индексом
 * делят аккаунт. Проекты идут параллельно, и один сценарий может обнулить
 * историю, пока другой её снимает, или добавить лист, который ломает счётчик
 * редакций на дашборде. Фикстуры у всех аккаунтов одинаковые, поэтому
 * картинки от изоляции не зависят.
 */

const PASSWORD = 'visual-pass-1234';
const DISPLAY_NAME = 'Visual Tester';
const CANONICAL_USERNAME = 'visual-tests';
const EMPTY_USERNAME = 'visual-empty';
const TABLES_USERNAME = 'visual-tables';
const SANDBOX_ADMIN_USERNAME = 'visual-sandbox-admin';
const MAX_SEEDED_WORKERS = 8;

/**
 * ─── LANDMARK: GAME FIXTURE DISCOVERY ───────────────────────────────────────
 * Игровые персонажи для сева больше не импортируются хостом напрямую: каждая
 * игра держит фикстуру в `src/games/<id>/tests/fixtures/visual.ts`, а
 * global-setup находит файлы перебором каталогов. Удаление папки игры
 * убирает и фикстуру, и её спеки — хост при этом не падает, просто сеет
 * меньше персонажей.
 *
 * Контракт фикстуры: default-экспорт — шаблон персонажа (`{ id, userId }`
 * сервер выдаёт сам). Сегмент игры для `state.characters` берётся из
 * `tests/visual.json` (`nameSegment`) — из того же объявления, что задаёт
 * `dnd`/`dh` в именах эталонов.
 */
export interface GameVisualFixture {
  /** id плагина — папка `src/games/<id>`. */
  pluginId: string;
  /** Сегмент игры в именах PNG и в `state.characters` (`dnd`, `dh`). */
  segment: string;
  /** Шаблон персонажа из default-экспорта фикстуры. */
  character: object;
  /**
   * `defaultStatus` из манифеста. Плагины в статусе `test` не видны обычной
   * роли, поэтому их листы сеются только служебному админу песочницы: иначе
   * `POST /api/characters` вернул бы 403 и уронил весь прогон.
   */
  defaultStatus: string;
}

function readJsonField(file: string, field: string): unknown {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<
      string,
      unknown
    >;
    return parsed[field];
  } catch {
    return undefined;
  }
}

/**
 * Импорт TS-фикстуры из global-setup.
 *
 * Node умеет снимать типы с `.ts` сам, поэтому обычно работает нативный
 * `import()`. Если рантайм этого не умеет или файл загружен Playwright как
 * CJS, пробуем `createRequire`: у Playwright зарегистрирован require-хук,
 * который компилирует TS так же, как спеки.
 */
async function importFixtureModule(
  file: string,
): Promise<Record<string, unknown>> {
  const url = pathToFileURL(file).href;
  try {
    return (await import(url)) as Record<string, unknown>;
  } catch (importError) {
    try {
      return createRequire(file)(file) as Record<string, unknown>;
    } catch {
      throw new Error(
        `Не удалось импортировать фикстуру ${path.relative(
          process.cwd(),
          file,
        )}: ${
          importError instanceof Error
            ? importError.message
            : String(importError)
        }`,
      );
    }
  }
}

/** Похоже ли значение на шаблон персонажа, а не на обёртку модуля. */
function isCharacterLike(value: unknown): value is object {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record.name === 'string' && typeof record.systemId === 'string';
}

/**
 * Достать персонажа из импортированного модуля фикстуры.
 *
 * Форма зависит от того, как рантайм загрузил файл: нативный ESM отдаёт
 * `{ default: character }`, а CJS-интероп может завернуть default ещё раз
 * (`{ default: { __esModule, default: character } }`). Поэтому идём по цепочке
 * `default`, пока значение не станет похоже на персонажа.
 */
function unwrapFixtureCharacter(
  imported: Record<string, unknown>,
): object | null {
  let candidate: unknown = imported.default ?? imported;
  for (let depth = 0; depth < 4; depth += 1) {
    if (isCharacterLike(candidate)) return candidate;
    if (!candidate || typeof candidate !== 'object') return null;
    if (!('default' in (candidate as Record<string, unknown>))) return null;
    candidate = (candidate as Record<string, unknown>).default;
  }
  return isCharacterLike(candidate) ? candidate : null;
}

/**
 * Все игровые фикстуры в порядке реестра плагинов (`plugin.json` → order,
 * затем id). Порядок важен: он задаёт порядок карточек на дашборде и порядок
 * листов в data-dir, а те зафиксированы эталонами.
 */
export async function discoverGameFixtures(
  rootDir: string,
): Promise<GameVisualFixture[]> {
  const gamesDir = path.join(rootDir, 'src', 'games');
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(gamesDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const files = entries
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const file = path.join(
        gamesDir,
        entry.name,
        'tests',
        'fixtures',
        'visual.ts',
      );
      if (!fs.existsSync(file)) return [];
      const order = readJsonField(
        path.join(gamesDir, entry.name, 'plugin.json'),
        'order',
      );
      const defaultStatus = readJsonField(
        path.join(gamesDir, entry.name, 'plugin.json'),
        'defaultStatus',
      );
      return [
        {
          pluginId: entry.name,
          file,
          order: typeof order === 'number' ? order : Number.MAX_SAFE_INTEGER,
          defaultStatus:
            typeof defaultStatus === 'string' ? defaultStatus : 'published',
        },
      ];
    })
    .sort(
      (a, b) => a.order - b.order || a.pluginId.localeCompare(b.pluginId, 'en'),
    );

  const fixtures: GameVisualFixture[] = [];
  const usedSegments = new Set<string>();
  for (const entry of files) {
    const character = unwrapFixtureCharacter(
      await importFixtureModule(entry.file),
    );
    if (!character) {
      console.warn(
        `[visual] ${entry.pluginId}: в tests/fixtures/visual.ts нет default-экспорта — игра пропущена`,
      );
      continue;
    }
    const declared = readJsonField(
      path.join(gamesDir, entry.pluginId, 'tests', 'visual.json'),
      'nameSegment',
    );
    const segment =
      typeof declared === 'string' && declared ? declared : entry.pluginId;
    if (usedSegments.has(segment)) {
      console.warn(
        `[visual] ${entry.pluginId}: сегмент "${segment}" уже занят другой игрой — игра пропущена`,
      );
      continue;
    }
    usedSegments.add(segment);
    fixtures.push({
      pluginId: entry.pluginId,
      segment,
      character,
      defaultStatus: entry.defaultStatus,
    });
  }
  return fixtures;
}

/**
 * ─── LANDMARK: ADMIN VISUAL FIXTURES ────────────────────────────────────────
 * Для снимков /admin нужен детерминированный список пользователей: в отличие
 * от дашборда, он не изолирован по воркерам. Поэтому global-setup пишет три
 * демо-аккаунта напрямую в data-dir временного сервера:
 *   • фиксированные даты создания/входа;
 *   • фиксированные роли и блокировки;
 *   • фиксированные листы персонажей и mtime их файлов.
 *
 * В таблице /admin эти аккаунты отфильтрованы поиском `visual-admin-`, так
 * что воркерские аккаунты и число воркеров на снимок не влияют. Числа в
 * карточках статистики — глобальные, их тест маскирует.
 *
 * Лист задаётся сегментом игры (`dnd`, `dh`), а не объектом фикстуры: тело
 * персонажа берётся из обнаруженных фикстур плагинов. Игр без фикстуры в
 * наборе нет — их листы просто не сеются.
 */
interface AdminDemoCharacter {
  /** Сегмент игры из `state.characters` (`dnd`, `dh`). */
  segment: string;
  id: string;
  updatedAt: string;
}

interface AdminDemoUser {
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  isBlocked: boolean;
  createdAt: string;
  lastLoginAt: string;
  characters: AdminDemoCharacter[];
}

const ADMIN_DEMO_USERS: AdminDemoUser[] = [
  {
    username: 'visual-admin-alice',
    displayName: 'Alice Ashford',
    role: 'user',
    isBlocked: false,
    createdAt: '2025-01-10T10:00:00.000Z',
    lastLoginAt: '2025-04-01T09:30:00.000Z',
    characters: [
      {
        segment: 'dnd',
        id: 'visual-admin-alice-dnd',
        updatedAt: '2025-05-01T12:00:00.000Z',
      },
      {
        segment: 'dh',
        id: 'visual-admin-alice-dh',
        updatedAt: '2025-05-02T12:00:00.000Z',
      },
    ],
  },
  {
    username: 'visual-admin-bob',
    displayName: 'Bob Brannigan',
    role: 'user',
    isBlocked: true,
    createdAt: '2025-02-20T11:00:00.000Z',
    lastLoginAt: '2025-04-10T18:00:00.000Z',
    characters: [
      {
        segment: 'dnd',
        id: 'visual-admin-bob-dnd',
        updatedAt: '2025-05-03T12:00:00.000Z',
      },
    ],
  },
  {
    username: 'visual-admin-carol',
    displayName: 'Carol Voss',
    role: 'admin',
    isBlocked: false,
    createdAt: '2025-03-05T12:00:00.000Z',
    lastLoginAt: '2025-04-20T08:15:00.000Z',
    characters: [],
  },
];

async function requestJson<T>(
  baseURL: string,
  pathname: string,
  init?: RequestInit,
): Promise<{ status: number; body: T; headers: Headers }> {
  const response = await fetch(`${baseURL}${pathname}`, {
    ...init,
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return {
    status: response.status,
    body: body as T,
    headers: response.headers,
  };
}

async function waitForServer(baseURL: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseURL}/login`, {
        signal: AbortSignal.timeout(5_000),
        redirect: 'manual',
      });
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Сервер ${baseURL} не отвечает: ${lastError}`);
}

/** Сколько воркеров засеять: env → конфиг Playwright → 1. */
export function resolveWorkerCount(config: FullConfig): number {
  const raw =
    process.env.DCS_VISUAL_WORKERS ??
    (typeof config.workers === 'number' ? config.workers : 1);
  const parsed = Number.parseInt(String(raw), 10);
  const count = Number.isFinite(parsed) ? parsed : 1;
  return Math.min(Math.max(count, 1), MAX_SEEDED_WORKERS);
}

interface SeedOptions {
  /** Создавать ли персонажей (canonical нужен только для /settings). */
  withCharacters: boolean;
  /** Обнаруженные фикстуры игр: по листу на каждую (в порядке реестра). */
  fixtures: GameVisualFixture[];
}

/** Регистрирует/переиспользует аккаунт и (при желании) сеет персонажей. */
async function seedAccount(
  baseURL: string,
  username: string,
  options: SeedOptions,
): Promise<VisualAccount> {
  // Регистрация отдельным роутом; 409 значит, что аккаунт уже есть
  // (прогон против постоянного --base-url) — дальше просто логинимся.
  const registration = await requestJson<{
    success: boolean;
    user?: VisualUser;
    error?: string;
  }>(baseURL, '/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username,
      password: PASSWORD,
      displayName: DISPLAY_NAME,
      recoveryPhrase: VISUAL_RECOVERY_PHRASE,
      consent: true,
      privacyVersion: PRIVACY_VERSION,
      termsVersion: TERMS_VERSION,
    }),
  });
  if (registration.status !== 200 && registration.status !== 409) {
    throw new Error(
      `Не удалось зарегистрировать ${username}: HTTP ${registration.status} ` +
        JSON.stringify(registration.body),
    );
  }

  const login = async () => {
    const auth = await requestJson<{
      success: boolean;
      isNewUser?: boolean;
      user?: VisualUser;
      error?: string;
    }>(baseURL, '/api/auth', {
      method: 'POST',
      body: JSON.stringify({ username, password: PASSWORD }),
    });
    if (auth.status !== 200 || !auth.body.success || !auth.body.user) {
      throw new Error(
        `Не удалось войти ${username}: HTTP ${auth.status} ${JSON.stringify(auth.body)}`,
      );
    }
    // Сессия теперь cookie: сырые fetch не хранят cookie jar, таскаем вручную.
    const sessionCookie = (auth.headers.get('set-cookie') || '').split(';')[0];
    if (!sessionCookie) {
      throw new Error(`Не удалось получить сессионную cookie для ${username}`);
    }
    return { user: auth.body.user, sessionCookie };
  };

  let { user, sessionCookie } = await login();
  const authed = (init: RequestInit = {}): RequestInit => ({
    ...init,
    headers: { ...(init.headers || {}), cookie: sessionCookie },
  });

  // Recovery phrase нужен, чтобы RecoveryModal не открывался поверх страниц.
  if (!user.hasRecoveryPhrase) {
    const phrase = await requestJson<{ success: boolean; error?: string }>(
      baseURL,
      '/api/auth/phrase',
      authed({
        method: 'POST',
        body: JSON.stringify({
          phrase: VISUAL_RECOVERY_PHRASE,
          currentPassword: PASSWORD,
        }),
      }),
    );
    if (phrase.status !== 200 || !phrase.body.success) {
      throw new Error(
        `Не удалось сохранить recovery phrase (${username}): HTTP ${phrase.status} ` +
          JSON.stringify(phrase.body),
      );
    }
    ({ user, sessionCookie } = await login());
  }

  // Чистим листы от предыдущего прогона, чтобы дашборд был детерминированным.
  const existing = await requestJson<Array<{ id: string }>>(
    baseURL,
    '/api/characters',
    authed(),
  );
  if (existing.status === 200 && Array.isArray(existing.body)) {
    for (const character of existing.body) {
      await fetch(
        `${baseURL}/api/characters/${encodeURIComponent(character.id)}`,
        {
          method: 'DELETE',
          headers: { cookie: sessionCookie },
          signal: AbortSignal.timeout(10_000),
        },
      ).catch(() => undefined);
    }
  }

  const create = async (fixture: object, label: string): Promise<string> => {
    if (!options.withCharacters) return '';
    const created = await requestJson<{ id?: string; error?: string }>(
      baseURL,
      '/api/characters',
      authed({ method: 'POST', body: JSON.stringify(fixture) }),
    );
    if (created.status !== 201 || !created.body.id) {
      throw new Error(
        `Не удалось создать персонажа (${label}, ${username}): HTTP ${created.status} ` +
          JSON.stringify(created.body),
      );
    }
    return created.body.id;
  };

  const characters: Record<string, string> = {};
  for (const fixture of options.fixtures) {
    // `test`-плагины не видны обычной роли: их листы сеет
    // `ensureSandboxAdmin` для аккаунта, который их действительно видит.
    if (fixture.defaultStatus === 'test') continue;
    const id = await create(fixture.character, fixture.pluginId);
    if (id) characters[fixture.segment] = id;
  }

  return {
    username,
    password: PASSWORD,
    user: { ...user, hasRecoveryPhrase: true },
    characters,
    dndId: characters.dnd ?? '',
    dhId: characters.dh ?? '',
  };
}

/** Логин/пароль служебного админа из `<data-dir>/.initial-admin.txt`. */
function readInitialAdminCredentials(
  dataDir: string,
): { username: string; password: string } | null {
  try {
    const text = fs.readFileSync(
      path.join(dataDir, '.initial-admin.txt'),
      'utf8',
    );
    const username = /^Login:\s+(.+)$/m.exec(text)?.[1]?.trim();
    const password = /^Password:\s+(.+)$/m.exec(text)?.[1]?.trim();
    return username && password ? { username, password } : null;
  } catch {
    return null;
  }
}

/**
 * uid по логину — читаем каталог напрямую. Демо-аккаунты для /admin не
 * логинятся (заблокированный bob иначе не смог бы войти), поэтому uid из
 * индекса не годится.
 */
function findUidByUsername(dataDir: string, username: string): string | null {
  const usersDir = path.join(dataDir, 'users');
  const wanted = username.toLowerCase().trim();

  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(usersDir, { withFileTypes: true });
  } catch {
    return null;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      const raw = JSON.parse(
        fs.readFileSync(path.join(usersDir, entry.name, 'user.json'), 'utf8'),
      ) as { username?: unknown; email?: unknown };
      const login = String(raw.username ?? raw.email ?? '')
        .toLowerCase()
        .trim();
      if (login === wanted) return entry.name;
    } catch {
      // Битый профиль не мешает найти остальные.
    }
  }
  return null;
}

/**
 * Демо-аккаунты, заведённые в обход `/api/auth/register` (стартовый админ из
 * `.initial-admin.txt`), не имеют строки в журнале согласий, а вход без неё
 * теперь закрыт. Дописываем им согласие действующей редакции — как если бы
 * они приняли её при первом входе.
 */
function ensureFixtureConsents(dataDir: string): void {
  const usersDir = path.join(dataDir, 'users');
  const file = path.join(dataDir, 'consents.jsonl');

  const covered = new Set<string>();
  try {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const record = JSON.parse(line) as {
          uid?: string;
          version?: string;
          termsVersion?: string;
        };
        if (
          record.uid &&
          record.version === PRIVACY_VERSION &&
          record.termsVersion === TERMS_VERSION
        ) {
          covered.add(record.uid);
        }
      } catch {
        // Битая строка не мешает дописать остальные.
      }
    }
  } catch {
    // Журнала ещё нет — это нормальный первый прогон.
  }

  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(usersDir, { withFileTypes: true });
  } catch {
    return;
  }

  const lines: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || covered.has(entry.name)) continue;
    lines.push(
      JSON.stringify({
        uid: entry.name,
        version: PRIVACY_VERSION,
        termsVersion: TERMS_VERSION,
        source: 'register',
        at: '2025-01-01T00:00:00.000Z',
      }),
    );
  }
  if (lines.length > 0) {
    fs.appendFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });
  }
}

async function signIn(
  baseURL: string,
  username: string,
  password: string,
): Promise<{ user: VisualUser; cookie: string }> {
  const res = await requestJson<{
    success: boolean;
    user?: VisualUser;
    error?: string;
  }>(baseURL, '/api/auth', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  if (res.status !== 200 || !res.body.success || !res.body.user) {
    throw new Error(
      `Не удалось войти ${username}: HTTP ${res.status} ${JSON.stringify(res.body)}`,
    );
  }
  const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
  if (!cookie) throw new Error(`Нет сессионной cookie для ${username}`);
  return { user: res.body.user, cookie };
}

/**
 * Открыть 10-минутное sudo-окно для служебного админа и вернуть cookie,
 * пригодную для PATCH в сиде. Админские мутации больше не принимают пароль
 * из тела.
 */
async function openSudoCookie(
  baseURL: string,
  cookie: string,
  password: string,
): Promise<string> {
  const response = await requestJson<{ success: boolean; error?: string }>(
    baseURL,
    '/api/auth/re-auth',
    {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({ currentPassword: password }),
    },
  );
  if (response.status !== 200 || !response.body.success) {
    throw new Error(
      `не удалось открыть sudo: HTTP ${response.status} ${JSON.stringify(response.body)}`,
    );
  }
  const sudo = (response.headers.get('set-cookie') || '').split(';')[0];
  if (!sudo) throw new Error('нет sudo-cookie');
  return `${cookie}; ${sudo}`;
}

/**
 * Демо-пользователь для /admin. Профиль и листы пишутся напрямую в data-dir:
 * публичный API не позволяет задать createdAt/lastLoginAt, а от них зависит
 * детерминизм снимка. Для заблокированного пользователя это ещё и
 * единственный способ засеять листы (вход ему запрещён).
 */
async function ensureAdminDemoUser(
  baseURL: string,
  dataDir: string,
  spec: AdminDemoUser,
  fixtures: GameVisualFixture[],
): Promise<void> {
  let uid = findUidByUsername(dataDir, spec.username);
  if (!uid) {
    const registration = await requestJson<{
      success: boolean;
      user?: VisualUser;
      error?: string;
    }>(baseURL, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: spec.username,
        password: PASSWORD,
        displayName: spec.displayName,
        recoveryPhrase: VISUAL_RECOVERY_PHRASE,
        consent: true,
        privacyVersion: PRIVACY_VERSION,
        termsVersion: TERMS_VERSION,
      }),
    });
    if (registration.status === 200 && registration.body.user) {
      uid = registration.body.user.uid;
    }
  }
  if (!uid) uid = findUidByUsername(dataDir, spec.username);
  if (!uid) {
    throw new Error(`Не удалось завести демо-пользователя ${spec.username}`);
  }

  const profileFile = path.join(dataDir, 'users', uid, 'user.json');
  const profile = JSON.parse(fs.readFileSync(profileFile, 'utf8')) as Record<
    string,
    unknown
  >;
  const next: Record<string, unknown> = {
    ...profile,
    schemaVersion: 9,
    uid,
    username: spec.username,
    displayName: spec.displayName,
    role: spec.role,
    isBlocked: spec.isBlocked,
    createdAt: spec.createdAt,
    updatedAt: spec.createdAt,
    lastLoginAt: spec.lastLoginAt,
    recoveryPhrase: VISUAL_RECOVERY_PHRASE,
    consent: true,
    privacyVersion: PRIVACY_VERSION,
    termsVersion: TERMS_VERSION,
  };
  if (spec.isBlocked) next.blockedAt = spec.lastLoginAt;
  else delete next.blockedAt;
  delete next.mustChangePassword;
  fs.writeFileSync(profileFile, JSON.stringify(next, null, 2), 'utf8');

  const charactersDir = path.join(dataDir, 'users', uid, 'characters');
  fs.rmSync(charactersDir, { recursive: true, force: true });
  fs.mkdirSync(charactersDir, { recursive: true });
  const characterBySegment = new Map(
    fixtures.map((fixture) => [fixture.segment, fixture.character]),
  );
  for (const character of spec.characters) {
    const fixture = characterBySegment.get(character.segment);
    // Игры с обнаруженной фикстурой нет (папку удалили) — листа тоже нет.
    if (!fixture) continue;
    const file = path.join(charactersDir, `${character.id}.json`);
    fs.writeFileSync(
      file,
      JSON.stringify({ ...fixture, id: character.id, userId: uid }, null, 2),
      'utf8',
    );
    // mtime задаёт колонку «Updated» в диалоге листов.
    const date = new Date(character.updatedAt);
    fs.utimesSync(file, date, date);
  }
}

/**
 * Отдельный админ для единственного сценария Sandbox: песочный лист живёт в
 * его аккаунте и не попадает на дашборд основного админа.
 */
async function ensureSandboxAdmin(
  baseURL: string,
  adminCookie: string,
  fixtures: GameVisualFixture[],
): Promise<VisualAccount> {
  const testFixtures = fixtures.filter(
    (fixture) => fixture.defaultStatus === 'test',
  );
  const registration = await requestJson<{ user?: VisualUser }>(
    baseURL,
    '/api/auth/register',
    {
      method: 'POST',
      body: JSON.stringify({
        username: SANDBOX_ADMIN_USERNAME,
        password: PASSWORD,
        displayName: 'Sandbox Admin',
        recoveryPhrase: VISUAL_RECOVERY_PHRASE,
        consent: true,
        privacyVersion: PRIVACY_VERSION,
        termsVersion: TERMS_VERSION,
      }),
    },
  );
  if (registration.status !== 200 && registration.status !== 409) {
    throw new Error(
      `регистрация ${SANDBOX_ADMIN_USERNAME}: HTTP ${registration.status}`,
    );
  }

  let uid = registration.body.user?.uid;
  if (!uid) {
    const list = await requestJson<{
      users: { uid: string; username: string }[];
    }>(baseURL, '/api/admin/users', { headers: { cookie: adminCookie } });
    uid = list.body.users.find(
      (candidate) => candidate.username === SANDBOX_ADMIN_USERNAME,
    )?.uid;
  }
  if (!uid) throw new Error('uid второго админа не найден');

  const patched = await requestJson<{ success: boolean }>(
    baseURL,
    `/api/admin/users/${uid}`,
    {
      method: 'PATCH',
      headers: { cookie: adminCookie },
      body: JSON.stringify({ role: 'admin' }),
    },
  );
  if (patched.status !== 200 || !patched.body.success) {
    throw new Error(`PATCH роли второго админа: HTTP ${patched.status}`);
  }

  const signed = await signIn(baseURL, SANDBOX_ADMIN_USERNAME, PASSWORD);
  const characters: Record<string, string> = {};
  for (const fixture of testFixtures) {
    const created = await requestJson<{ id?: string; error?: string }>(
      baseURL,
      '/api/characters',
      {
        method: 'POST',
        headers: { cookie: signed.cookie },
        body: JSON.stringify(fixture.character),
      },
    );
    if (created.status !== 201 || !created.body.id) {
      throw new Error(
        `Не удалось создать лист (${fixture.pluginId}, ` +
          `${SANDBOX_ADMIN_USERNAME}): HTTP ${created.status} ` +
          JSON.stringify(created.body),
      );
    }
    characters[fixture.segment] = created.body.id;
  }
  return {
    username: SANDBOX_ADMIN_USERNAME,
    password: PASSWORD,
    user: { ...signed.user, hasRecoveryPhrase: true },
    characters,
    dndId: '',
    dhId: '',
  };
}

/**
 * Подготовить админа и демо-аккаунты для снимков /admin. `null` — нет
 * доступа к data-dir (запуск с --base-url или прямой `playwright test`):
 * админские тесты в этом случае пропускаются, остальная регрессия работает.
 */
async function seedAdminFixtures(
  baseURL: string,
  fixtures: GameVisualFixture[],
): Promise<{
  admin: VisualAccount;
  sandboxAdmin: VisualAccount | null;
} | null> {
  const dataDir = process.env.DCS_VISUAL_DATA_DIR;
  if (!dataDir) {
    console.log(
      '[visual] /admin: DCS_VISUAL_DATA_DIR не задан — админские снимки пропущены',
    );
    return null;
  }

  try {
    const credentials = readInitialAdminCredentials(dataDir);
    if (!credentials) {
      throw new Error(`нет файла ${path.join(dataDir, '.initial-admin.txt')}`);
    }

    for (const spec of ADMIN_DEMO_USERS) {
      await ensureAdminDemoUser(baseURL, dataDir, spec, fixtures);
    }

    // Стартовый админ заведён приложением на старте, без регистрации.
    ensureFixtureConsents(dataDir);

    const first = await signIn(
      baseURL,
      credentials.username,
      credentials.password,
    );
    let user = first.user;
    if (user.role !== 'admin') {
      throw new Error(`${credentials.username} не администратор`);
    }

    // Иначе RecoveryModal откроется поверх /admin.
    if (!user.hasRecoveryPhrase) {
      const phrase = await requestJson<{ success: boolean; error?: string }>(
        baseURL,
        '/api/auth/phrase',
        {
          method: 'POST',
          headers: { cookie: first.cookie },
          body: JSON.stringify({
            phrase: VISUAL_RECOVERY_PHRASE,
            currentPassword: credentials.password,
          }),
        },
      );
      if (phrase.status !== 200 || !phrase.body.success) {
        throw new Error(
          `не удалось задать recovery phrase админу: HTTP ${phrase.status}`,
        );
      }
      ({ user } = await signIn(
        baseURL,
        credentials.username,
        credentials.password,
      ));
    }

    const admin: VisualAccount = {
      username: credentials.username,
      password: credentials.password,
      user: { ...user, hasRecoveryPhrase: true },
      characters: {},
      dndId: '',
      dhId: '',
    };

    let sandboxAdmin: VisualAccount | null = null;
    try {
      const sudoCookie = await openSudoCookie(
        baseURL,
        first.cookie,
        credentials.password,
      );
      sandboxAdmin = await ensureSandboxAdmin(baseURL, sudoCookie, fixtures);
    } catch (error) {
      console.warn(
        '[visual] Sandbox: отдельный админ не подготовлен —',
        error instanceof Error ? error.message : error,
      );
    }

    return { admin, sandboxAdmin };
  } catch (error) {
    console.warn(
      '[visual] /admin: не удалось подготовить данные —',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * Гостевые ссылки для снимков `/share/*`. Публичная страница не требует
 * логина, поэтому токен можно зафиксировать: он попадает в state и не меняет
 * PNG от прогона к прогону. В `shares.json` лежит только SHA-256, как в
 * приложении.
 */
function seedShareFixtures(workers: VisualAccount[]): void {
  const dataDir = process.env.DCS_VISUAL_DATA_DIR;
  if (!dataDir) {
    console.log(
      '[visual] /share: DCS_VISUAL_DATA_DIR не задан — снимки ссылки пропущены',
    );
    return;
  }

  const shares: Record<
    string,
    {
      uid: string;
      characterId: string;
      createdAt: string;
      expiresAt: null;
      includeHistory: boolean;
    }
  > = {};

  workers.forEach((worker, index) => {
    const dndId = worker.characters.dnd;
    const dhId = worker.characters.dh;
    if (!dndId) return;
    const token = shareTokenFor(index, 'plain');
    const historyToken = shareTokenFor(index, 'history');
    const hash = crypto
      .createHash('sha256')
      .update(token, 'utf8')
      .digest('hex');
    const historyHash = crypto
      .createHash('sha256')
      .update(historyToken, 'utf8')
      .digest('hex');
    shares[hash] = {
      uid: worker.user.uid,
      characterId: dndId,
      createdAt: '2026-01-10T10:00:00.000Z',
      expiresAt: null,
      includeHistory: false,
    };
    shares[historyHash] = {
      uid: worker.user.uid,
      characterId: dndId,
      createdAt: '2026-01-10T10:01:00.000Z',
      expiresAt: null,
      includeHistory: true,
    };
    // Второй токен — на второй лист набора: мобильная гостевая проверяется на
    // двух раскладках, а лист второй редакции трёхпанельный и ломался по ширине.
    let dhToken: string | undefined;
    if (dhId) {
      dhToken = shareTokenFor(index, 'dh');
      const dhHash = crypto
        .createHash('sha256')
        .update(dhToken, 'utf8')
        .digest('hex');
      shares[dhHash] = {
        uid: worker.user.uid,
        characterId: dhId,
        createdAt: '2026-01-10T10:02:00.000Z',
        expiresAt: null,
        includeHistory: false,
      };
    }

    worker.share = {
      token,
      historyToken,
      characterId: dndId,
      ...(dhToken && dhId ? { dhToken, dhCharacterId: dhId } : {}),
    };
  });

  fs.writeFileSync(
    path.join(dataDir, 'shares.json'),
    JSON.stringify({ version: 1, shares }, null, 2),
    'utf8',
  );
}

/** 43 символа base64url, уникальные на воркера. */
function shareTokenFor(
  index: number,
  variant: 'plain' | 'history' | 'dh',
): string {
  const prefix = `visual${variant}${index.toString(36)}`;
  return (prefix + 'A'.repeat(43)).slice(0, 43);
}

/**
 * Детерминированная история для снимков `/character/<id>/history`: фиксированные
 * даты, две сессии, создание, правки характеристик/инвентаря/заметок. Пишем
 * JSONL напрямую в data-dir, чтобы PNG не зависели от текущего времени.
 */
function seedHistoryFixtures(workers: VisualAccount[]): void {
  const dataDir = process.env.DCS_VISUAL_DATA_DIR;
  if (!dataDir) {
    console.log(
      '[visual] /history: DCS_VISUAL_DATA_DIR не задан — снимки истории пропущены',
    );
    return;
  }

  for (const worker of workers) {
    const dndId = worker.characters.dnd;
    if (!dndId) continue;
    const dir = path.join(dataDir, 'users', worker.user.uid, 'history');
    fs.mkdirSync(dir, { recursive: true });
    const records = [
      {
        v: 1,
        id: 'visual-history-create',
        at: '2026-01-10T17:55:00.000Z',
        source: 'create',
        changes: [],
        summary: { changed: 0, added: 0, removed: 0, bulk: 0 },
      },
      {
        v: 1,
        id: 'visual-history-1',
        at: '2026-01-10T18:00:00.000Z',
        source: 'save',
        changes: [
          {
            kind: 'changed',
            path: 'stats.strength',
            before: { value: 10 },
            after: { value: 12 },
          },
        ],
        summary: { changed: 1, added: 0, removed: 0, bulk: 0 },
      },
      {
        v: 1,
        id: 'visual-history-2',
        at: '2026-01-10T18:05:00.000Z',
        source: 'save',
        changes: [
          {
            kind: 'changed',
            path: 'inventory',
            key: 'visual-sword',
            label: 'Longsword',
            field: 'notes',
            before: { value: '' },
            after: { value: 'Notched after the crypt.' },
          },
          {
            kind: 'added',
            path: 'inventory',
            key: 'visual-potion',
            label: 'Potion of Healing',
            after: {
              value: {
                id: 'visual-potion',
                name: 'Potion of Healing',
                status: 'default',
                notes: '',
              },
            },
          },
        ],
        summary: { changed: 1, added: 1, removed: 0, bulk: 0 },
      },
      {
        v: 1,
        id: 'visual-history-3',
        at: '2026-02-14T19:00:00.000Z',
        source: 'save',
        changes: [
          {
            kind: 'changed',
            path: 'notes',
            before: { value: 'The old road was quiet.' },
            after: { value: 'The old road was quiet. We found the seal.' },
          },
        ],
        summary: { changed: 1, added: 0, removed: 0, bulk: 0 },
      },
    ];
    fs.writeFileSync(
      path.join(dir, `${dndId}.jsonl`),
      `${records.map((record) => JSON.stringify(record)).join('\n')}\n`,
      'utf8',
    );
  }
}

/**
 * ─── LANDMARK: PARTY VISUAL FIXTURES ────────────────────────────────────────
 * Столы для снимков дашборда: у каждого воркера хоста свой стол (роль
 * мастера) и чужой (роль игрока). Оба лежат в data-dir напрямую, а не
 * создаются через API: `updatedAt` от API — это «сейчас», и порядок карточек
 * с датами менялся бы от прогона к прогону. Даты сессий считаются от момента
 * сева (3 и 9 дней назад), поэтому подпись «3 дня назад» стабильна, а не
 * зависит от календаря.
 *
 * Второй участник — синтетический uid без профиля: имя берётся из снимка
 * `displayName`, а аккаунт ему не нужен. Так состав и счётчики одинаковы при
 * любом числе воркеров.
 */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const HOST_PARTY_PROJECTS = new Set(['desktop', 'mobile', 'tablet']);

function seedId(
  prefix:
    'p' | 'm' | 'g' | 's' | 'n' | 'sc' | 'sp' | 'tk' | 'po' | 'ch' | 'loc',
  value: number,
): string {
  let body = '';
  let rest = value;
  for (let index = 0; index < 10; index += 1) {
    body = CROCKFORD[rest % 32] + body;
    rest = Math.floor(rest / 32);
  }
  return `${prefix}_${body}`;
}

/** UUID без профиля: валиден для `isUid`, но аккаунта с ним нет. */
function syntheticUid(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}

function daysAgoIso(days: number, hours = 0): string {
  return new Date(
    Date.now() - days * 86_400_000 - hours * 3_600_000,
  ).toISOString();
}

const PARTY_PERMISSIONS = {
  notes: true,
  sheetNotes: true,
  backstory: true,
  quests: true,
};

interface SeededSession {
  id: string;
  title: string;
  date: string;
  recap: string;
  gmNotes?: string;
  xp?: number;
  loot?: string;
  attendance: string[];
  updatedAt: string;
}

interface SeededNote {
  id: string;
  title: string;
  body: string;
  tag?: 'prep' | 'npc' | 'location' | 'secret' | 'other';
  visibility?: 'all' | string[];
}

/**
 * Профиль синтетического участника: без него `resolveMemberDisplayName` и
 * `getCharacterFromServer` не найдут владельца, и визитка в ростере станет
 * «лист недоступен». Вход таким аккаунтом не нужен — это только данные.
 */
function seedSyntheticUser(
  dataDir: string,
  uid: string,
  username: string,
  displayName: string,
): void {
  const dir = path.join(dataDir, 'users', uid);
  fs.mkdirSync(path.join(dir, 'characters'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'user.json'),
    JSON.stringify(
      {
        schemaVersion: 9,
        uid,
        username,
        displayName,
        passwordHash: 'scrypt$visual$seed',
        role: 'user',
        isBlocked: false,
        createdAt: daysAgoIso(60),
        updatedAt: daysAgoIso(60),
      },
      null,
      2,
    ),
    'utf8',
  );
  const characterDir = path.join(dir, 'characters');
  // Пустой каталог нужен, чтобы чтение не считало аккаунт битым.
  fs.mkdirSync(characterDir, { recursive: true });
}

/** Лист синтетического участника: клон фикстуры редакции с новым именем. */
function seedSyntheticCharacter(
  dataDir: string,
  uid: string,
  input: {
    id: string;
    name: string;
    systemId: string;
    character: object;
  },
): void {
  const dir = path.join(dataDir, 'users', uid, 'characters');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${input.id}.json`);
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        ...input.character,
        id: input.id,
        name: input.name,
        systemId: input.systemId,
        userId: uid,
      },
      null,
      2,
    ),
    'utf8',
  );
  const date = new Date(daysAgoIso(30));
  fs.utimesSync(file, date, date);
}

function writeDocFile(
  dataDir: string,
  partyId: string,
  name: 'notes' | 'shared' | 'journal',
  docs: object[],
  updatedAt: string,
): void {
  fs.writeFileSync(
    path.join(dataDir, 'parties', partyId, `${name}.json`),
    JSON.stringify({ v: 1, rev: 1, updatedAt, docs }, null, 2),
    'utf8',
  );
}

function partyFiles(
  dataDir: string,
  record: Record<string, unknown>,
  content: {
    sessions: SeededSession[];
    notes?: SeededNote[];
    shared?: SeededNote[];
  },
): void {
  const dir = path.join(dataDir, 'parties', String(record.id));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'party.json'),
    JSON.stringify(record, null, 2),
    'utf8',
  );
  writeDocFile(
    dataDir,
    String(record.id),
    'journal',
    content.sessions.map((session) => ({
      id: session.id,
      title: session.title,
      date: session.date,
      recap: session.recap,
      ...(session.gmNotes === undefined ? {} : { gmNotes: session.gmNotes }),
      ...(session.xp === undefined ? {} : { xp: session.xp }),
      ...(session.loot === undefined ? {} : { loot: session.loot }),
      attendance: session.attendance,
      updatedAt: session.updatedAt,
      rev: 1,
    })),
    content.sessions[0]?.updatedAt ?? daysAgoIso(3),
  );

  if (content.notes) {
    writeDocFile(
      dataDir,
      String(record.id),
      'notes',
      content.notes.map((doc) => ({
        id: doc.id,
        title: doc.title,
        body: doc.body,
        kind: 'note',
        ...(doc.tag === undefined ? {} : { tag: doc.tag }),
        createdAt: daysAgoIso(20),
        updatedAt: daysAgoIso(10),
        rev: 1,
      })),
      daysAgoIso(10),
    );
  }

  if (content.shared) {
    writeDocFile(
      dataDir,
      String(record.id),
      'shared',
      content.shared.map((doc) => ({
        id: doc.id,
        title: doc.title,
        body: doc.body,
        kind: 'handout',
        visibility: doc.visibility ?? 'all',
        createdAt: daysAgoIso(20),
        updatedAt: daysAgoIso(12),
        rev: 1,
      })),
      daysAgoIso(12),
    );
  }
}

/**
 * Засеять столы хостовым воркерам. Возвращает `false`, если data-dir
 * недоступен (запуск с `--base-url`): тогда снимки со столами пропускаются.
 *
 * У каждого стола два участника: сам воркер и синтетический напарник с
 * профилем и листами. Так ростер показывает доступные листы, а не карточки
 * «лист недоступен», и счётчики не расходятся с содержимым.
 */
function seedPartyFixtures(
  workers: VisualAccount[],
  projects: string[],
  workerCount: number,
  fixtures: GameVisualFixture[],
): boolean {
  const dataDir = process.env.DCS_VISUAL_DATA_DIR;
  if (!dataDir) {
    console.log(
      '[visual] /tables: DCS_VISUAL_DATA_DIR не задан — снимки со столами пропущены',
    );
    return false;
  }

  const inviteKey = process.env.DCS_INVITE_KEY?.trim();
  let seeded = 0;
  workers.forEach((worker, absoluteIndex) => {
    const projectName = projects[Math.floor(absoluteIndex / workerCount)];
    if (!HOST_PARTY_PROJECTS.has(projectName)) return;

    // Редакции и листы берём из обнаруженных фикстур, а не из имён игр:
    // host-сетап не должен знать конкретную редакцию (D24).
    const published = fixtures.filter(
      (fixture) => fixture.defaultStatus !== 'test',
    );
    const gmFixture = published[0] ?? fixtures[0];
    const gmSystemId = gmFixture?.pluginId ?? 'test-system';
    // Оба стола одной редакции: лист воркера привязан к обоим, и попап
    // «Столы (N)» показывает настоящий multi-table warning. Разные редакции
    // такой сценарий не воспроизводят — грант между ними запрещён.
    const playerSystemId = gmSystemId;
    const gmTemplate = gmFixture?.character ?? {};
    const playerTemplate = gmTemplate;
    const characterIds = fixtures
      .map((fixture) => worker.characters[fixture.segment])
      .filter((id): id is string => Boolean(id));

    const base = (absoluteIndex + 1) * 10;
    const partnerUid = syntheticUid(absoluteIndex + 1);
    const gmOwnerUid = syntheticUid(absoluteIndex + 1001);
    const partnerUsername = `visualpartner${absoluteIndex + 1}`;
    const gmOwnerUsername = `visualgm${absoluteIndex + 1}`;
    const gmMemberId = seedId('m', base + 1);
    const partnerMemberId = seedId('m', base + 2);
    const gmPartyId = seedId('p', base + 3);
    const playerPartyId = seedId('p', base + 4);
    // Производный код приглашения считается от id стола и момента выпуска:
    // фиксированный createdAt делает код стола детерминированным.
    const invite = inviteKey ? fixtureInvite(gmPartyId, inviteKey) : null;
    const gmOwnerMemberId = seedId('m', base + 5);
    const workerPlayerMemberId = seedId('m', base + 6);
    // Архивные столы: роль спрашивающего разная, чтобы на одной вкладке
    // «Столы» были обе матрицы действий — владелец и игрок.
    const archivedGmPartyId = seedId('p', base + 7);
    const archivedPlayerPartyId = seedId('p', base + 8);
    const archivedGmMemberId = seedId('m', base + 7);
    const archivedPartnerMemberId = seedId('m', base + 8);
    const archivedGmOwnerMemberId = seedId('m', base + 9);
    const archivedWorkerPlayerMemberId = seedId('m', base + 10);
    const gmOwnerName = worker.user.displayName || 'Visual Tester';
    const partnerName = 'Anya Petrova';

    const partnerPcId = `visualpc${base}`;
    const partnerNpcIds = [1, 2, 3].map((n) => `visualnpc${base}${n}`);
    const gmOwnerNpcIds = [1, 2].map((n) => `visualgm${base}${n}`);

    seedSyntheticUser(dataDir, partnerUid, partnerUsername, partnerName);
    seedSyntheticUser(dataDir, gmOwnerUid, gmOwnerUsername, 'Vlad K.');
    seedSyntheticCharacter(dataDir, partnerUid, {
      id: partnerPcId,
      name: 'Mira Voss',
      systemId: gmSystemId,
      character: gmTemplate,
    });
    partnerNpcIds.forEach((id, index) => {
      seedSyntheticCharacter(dataDir, partnerUid, {
        id,
        name: ['Bandit', 'Cultist', 'Wolf'][index] ?? 'Thug',
        systemId: gmSystemId,
        character: gmTemplate,
      });
    });
    gmOwnerNpcIds.forEach((id, index) => {
      seedSyntheticCharacter(dataDir, gmOwnerUid, {
        id,
        name: ['Choir Warden', 'Pilgrim'][index] ?? 'Cultist',
        systemId: playerSystemId,
        character: playerTemplate,
      });
    });

    const member = (
      id: string,
      uid: string,
      role: 'gm' | 'player',
      displayName: string,
      joinedAt: string,
    ) => ({ id, uid, role, displayName, joinedAt });

    const grant = (
      value: number,
      memberId: string,
      characterId: string,
      kind: 'pc' | 'npc',
      active: boolean,
    ) => ({
      id: seedId('g', base + value),
      memberId,
      characterId,
      mode: 'sheet',
      permissions: PARTY_PERMISSIONS,
      kind,
      active,
      visibleToPlayers: kind === 'npc',
      updatedAt: daysAgoIso(35),
    });

    const gmCharacterId = characterIds[0] ?? 'visualsheet-one';
    const playerCharacterId = gmCharacterId;

    partyFiles(
      dataDir,
      {
        v: 3,
        id: gmPartyId,
        name: 'The Glass Canyon',
        description: '',
        systemId: gmSystemId,
        ownerUid: worker.user.uid,
        createdAt: daysAgoIso(40),
        updatedAt: daysAgoIso(0, 1),
        rev: 2,
        grantsRev: 2,
        chapters: [],
        locations: [],
        members: [
          member(
            gmMemberId,
            worker.user.uid,
            'gm',
            gmOwnerName,
            daysAgoIso(40),
          ),
          member(
            partnerMemberId,
            partnerUid,
            'player',
            partnerName,
            daysAgoIso(35),
          ),
        ],
        grants: [
          grant(5, gmMemberId, gmCharacterId, 'pc', true),
          grant(6, partnerMemberId, partnerPcId, 'pc', true),
          // NPC-листы принадлежат напарнику: грант обязан ссылаться на
          // владельца листа, иначе ростер честно покажет «лист недоступен».
          grant(7, partnerMemberId, partnerNpcIds[0], 'npc', false),
          grant(8, partnerMemberId, partnerNpcIds[1], 'npc', false),
          grant(9, partnerMemberId, partnerNpcIds[2], 'npc', false),
        ],
        // Живой общий код для визуального сценария `/join`: превью стола
        // требует разрешимый код, иначе страница честно показала бы «истёк».
        invite: invite
          ? {
              hash: invite.hash,
              createdAt: FIXTURE_INVITE_CREATED_AT,
              expiresAt: daysAgoIso(-6),
              uses: 0,
              maxUses: 50,
            }
          : null,
        settings: {
          playersSeeRoster: true,
          defaultGrant: { mode: 'sheet', permissions: PARTY_PERMISSIONS },
        },
      },
      {
        sessions: [
          {
            id: seedId('s', base + 1),
            title: 'Session 12',
            date: '2026-02-14',
            recap:
              'The party crossed the canyon and found the sealed gate under the bridge.',
            gmNotes:
              'The bridge is trapped: a pressure plate on the second beam.',
            xp: 150,
            loot: 'Silver key, 40 gp',
            attendance: [gmMemberId, partnerMemberId],
            updatedAt: daysAgoIso(3),
          },
          {
            id: seedId('s', base + 3),
            title: 'Session 11',
            date: '2026-02-07',
            recap: 'They talked their way past the toll keepers.',
            gmNotes: 'The toll keeper is a doppelganger.',
            xp: 90,
            attendance: [gmMemberId, partnerMemberId],
            updatedAt: daysAgoIso(10),
          },
        ],
        notes: [
          {
            id: seedId('n', base + 1),
            title: 'The broken bridge',
            body: 'The second beam gives way under weight over 120 kg. The cult watches the crossing from the east ledge.',
            tag: 'prep',
          },
          {
            id: seedId('n', base + 2),
            title: 'Cult safehouse',
            body: 'A hidden cellar behind the tannery. The password is "glass".',
            tag: 'secret',
          },
        ],
        shared: [
          {
            id: seedId('s', base + 4),
            title: 'Map of the canyon',
            body: 'A hand-drawn map with the safe path across the bridge.',
            visibility: 'all',
          },
          {
            id: seedId('s', base + 5),
            title: 'Letter from the warden',
            body: 'The warden asks the party to inspect the northern gate.',
            visibility: 'all',
          },
        ],
      },
    );

    partyFiles(
      dataDir,
      {
        v: 3,
        id: playerPartyId,
        name: 'The Sunken Cathedral',
        description: '',
        systemId: playerSystemId,
        ownerUid: gmOwnerUid,
        createdAt: daysAgoIso(50),
        updatedAt: daysAgoIso(0, 2),
        rev: 2,
        grantsRev: 2,
        chapters: [],
        locations: [],
        members: [
          member(gmOwnerMemberId, gmOwnerUid, 'gm', 'Vlad K.', daysAgoIso(50)),
          member(
            workerPlayerMemberId,
            worker.user.uid,
            'player',
            gmOwnerName,
            daysAgoIso(45),
          ),
        ],
        grants: [
          grant(2, workerPlayerMemberId, playerCharacterId, 'pc', true),
          grant(3, gmOwnerMemberId, gmOwnerNpcIds[0], 'npc', false),
          grant(4, gmOwnerMemberId, gmOwnerNpcIds[1], 'npc', false),
        ],
        invite: null,
        settings: {
          playersSeeRoster: true,
          defaultGrant: { mode: 'sheet', permissions: PARTY_PERMISSIONS },
        },
      },
      {
        sessions: [
          {
            id: seedId('s', base + 2),
            title: 'Session 4',
            date: '2026-02-10',
            recap: 'The cathedral doors opened by themselves at midnight.',
            gmNotes: 'The choir is not human.',
            xp: 90,
            attendance: [gmOwnerMemberId, workerPlayerMemberId],
            updatedAt: daysAgoIso(9),
          },
        ],
        shared: [
          {
            id: seedId('s', base + 6),
            title: 'The sunken cathedral',
            body: 'A short handout about the flooded nave and its bells.',
            visibility: 'all',
          },
        ],
      },
    );

    /*
      Архивные столы для вкладки «Столы» на `/archive`. `archivedAt` — от
      момента сева (12 и 21 день назад), чтобы подпись «12 days ago» не
      зависела от календаря, а `archivedBy` остаётся серверным полем и в
      ответ API не попадает. Карточке нужны ненулевые счётчики, поэтому у
      каждого стола два участника и настоящие гранты на посеянные листы.
    */
    partyFiles(
      dataDir,
      {
        v: 3,
        id: archivedGmPartyId,
        name: 'The Hollow Crown',
        description: '',
        systemId: gmSystemId,
        ownerUid: worker.user.uid,
        createdAt: daysAgoIso(90),
        updatedAt: daysAgoIso(12),
        rev: 3,
        grantsRev: 2,
        chapters: [],
        locations: [],
        archivedAt: daysAgoIso(12),
        archivedBy: worker.user.uid,
        members: [
          member(
            archivedGmMemberId,
            worker.user.uid,
            'gm',
            gmOwnerName,
            daysAgoIso(90),
          ),
          member(
            archivedPartnerMemberId,
            partnerUid,
            'player',
            partnerName,
            daysAgoIso(80),
          ),
        ],
        grants: [
          grant(10, archivedGmMemberId, gmCharacterId, 'pc', true),
          grant(11, archivedPartnerMemberId, partnerPcId, 'pc', true),
          grant(12, archivedPartnerMemberId, partnerNpcIds[0], 'npc', false),
        ],
        invite: null,
        settings: {
          playersSeeRoster: true,
          defaultGrant: { mode: 'sheet', permissions: PARTY_PERMISSIONS },
        },
      },
      { sessions: [] },
    );

    partyFiles(
      dataDir,
      {
        v: 3,
        id: archivedPlayerPartyId,
        name: 'Tomb of Annihilation',
        description: '',
        systemId: playerSystemId,
        ownerUid: gmOwnerUid,
        createdAt: daysAgoIso(120),
        updatedAt: daysAgoIso(21),
        rev: 2,
        grantsRev: 2,
        chapters: [],
        locations: [],
        archivedAt: daysAgoIso(21),
        archivedBy: gmOwnerUid,
        members: [
          member(
            archivedGmOwnerMemberId,
            gmOwnerUid,
            'gm',
            'Vlad K.',
            daysAgoIso(120),
          ),
          member(
            archivedWorkerPlayerMemberId,
            worker.user.uid,
            'player',
            gmOwnerName,
            daysAgoIso(115),
          ),
        ],
        grants: [
          grant(
            13,
            archivedWorkerPlayerMemberId,
            playerCharacterId,
            'pc',
            true,
          ),
          grant(14, archivedGmOwnerMemberId, gmOwnerNpcIds[0], 'npc', false),
        ],
        invite: null,
        settings: {
          playersSeeRoster: true,
          defaultGrant: { mode: 'sheet', permissions: PARTY_PERMISSIONS },
        },
      },
      { sessions: [] },
    );

    worker.parties = {
      gmId: gmPartyId,
      playerId: playerPartyId,
      archivedGmId: archivedGmPartyId,
      archivedPlayerId: archivedPlayerPartyId,
    };
    seeded += 1;
  });

  console.log(`[visual] столы посеяны: ${seeded} воркеров хоста`);
  return seeded > 0;
}

const DISPLAY_USERNAME = 'visual-display';
const DISPLAY_PLAYER_USERNAME = 'visual-display-player';
const DISPLAY_PARTY_ID = seedId('p', 9001);
const DISPLAY_GM_MEMBER = seedId('m', 9001);
const DISPLAY_PLAYER_MEMBER = seedId('m', 9002);
const DISPLAY_PC_CHARACTER = 'visualdisplaypc';
const DISPLAY_NPC_CHARACTER = 'visualdisplaynpc';
const DISPLAY_CHAPTER_ID = seedId('ch', 9001);
const DISPLAY_CHAPTER_TWO_ID = seedId('ch', 9002);
const DISPLAY_LOCATION_ID = seedId('loc', 9001);
const DISPLAY_SCENE_ID = seedId('sc', 9001);
const DISPLAY_SCENE_TWO_ID = seedId('sc', 9002);
const DISPLAY_LOCATION_HALL_ID = seedId('sc', 9003);
const DISPLAY_LOCATION_CORRIDOR_ID = seedId('sc', 9004);
const DISPLAY_LOCATION_EAST_ID = seedId('sc', 9005);
const DISPLAY_TOKEN_PC = seedId('tk', 9001);
const DISPLAY_TOKEN_ENEMY = seedId('tk', 9002);
const DISPLAY_TOKEN_ENEMY_TWO = seedId('tk', 9003);
const DISPLAY_TOKEN_HIDDEN = seedId('tk', 9004);
const DISPLAY_TOKEN_ALLY = seedId('tk', 9005);

interface DisplayFixtures {
  account: VisualAccount;
  player: VisualAccount;
  partyId: string;
  token: string;
}

/**
 * Токен и hash дисплейной ссылки. Времена выпуска фиксированы, а
 * scripts/visual.sh задаёт общий DCS_INVITE_KEY: HMAC-адрес не меняется от
 * прогона к прогону, и эталоны редактора/ТВ не «плывут». Без ключа (сервер
 * поднят вручную) ссылка случайна — снимки ТВ тогда не сравниваются.
 */
function displayTokenFor(
  partyId: string,
  createdAt: string,
): { token: string; hash: string } {
  const inviteKey = process.env.DCS_INVITE_KEY?.trim();
  let token: string;
  if (inviteKey) {
    const displayKey = crypto
      .createHmac('sha256', Buffer.from(inviteKey, 'base64'))
      .update('display:key')
      .digest();
    const digest = crypto
      .createHmac('sha256', displayKey)
      .update(`display:token:${partyId}:${createdAt}`)
      .digest();
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    const body = Array.from(digest.subarray(0, 16))
      .map((byte) => alphabet[byte % alphabet.length])
      .join('');
    token = body.match(/.{4}/g)!.join('-');
  } else {
    token = crypto.randomBytes(32).toString('base64url');
  }
  const hash = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  return { token, hash };
}

/**
 * ─── LANDMARK: DISPLAY FIXTURES ───────────────────────────────────────────
 * Отдельный стол для снимков ТВ-экрана и редактора сцен: свой аккаунт
 * `visual-display`, поэтому его партия не появляется в снимках `/tables` и
 * дашборда, а редактор можно снимать без мутаций воркерских столов.
 *
 * Сцена и дисплейная ссылка пишутся в data-dir напрямую (как столы воркеров):
 * токен известен setup-у, а на диске остаётся только его SHA-256 — снимок
 * показывает настоящий публичный экран, а не подделку.
 */
async function seedDisplayFixtures(
  baseURL: string,
  fixtures: GameVisualFixture[],
): Promise<DisplayFixtures | null> {
  const dataDir = process.env.DCS_VISUAL_DATA_DIR;
  if (!dataDir) {
    console.log(
      '[visual] /display: DCS_VISUAL_DATA_DIR не задан — снимки экрана и редактора пропущены',
    );
    return null;
  }
  const fixture =
    fixtures.find((item) => item.defaultStatus !== 'test') ?? fixtures[0];
  if (!fixture) return null;

  const account = await seedAccount(baseURL, DISPLAY_USERNAME, {
    withCharacters: true,
    fixtures,
  });
  const player = await seedAccount(baseURL, DISPLAY_PLAYER_USERNAME, {
    withCharacters: false,
    fixtures,
  });
  const systemId = fixture.pluginId;
  const template = fixture.character;

  seedSyntheticCharacter(dataDir, player.user.uid, {
    id: DISPLAY_PC_CHARACTER,
    name: 'Mira Voss',
    systemId,
    character: template,
  });
  seedSyntheticCharacter(dataDir, account.user.uid, {
    id: DISPLAY_NPC_CHARACTER,
    name: 'Harpy A',
    systemId,
    character: template,
  });

  const nowIso = daysAgoIso(0);
  const createdAt = daysAgoIso(40);
  // Времена выпуска ссылки фиксированы (см. `displayTokenFor`).
  const displayCreatedAt = '2026-01-01T00:00:00.000Z';
  const { token, hash } = displayTokenFor(DISPLAY_PARTY_ID, displayCreatedAt);

  partyFiles(
    dataDir,
    {
      v: 3,
      id: DISPLAY_PARTY_ID,
      name: 'The Glass Canyon',
      description: '',
      systemId,
      ownerUid: account.user.uid,
      createdAt,
      updatedAt: daysAgoIso(0, 1),
      rev: 2,
      grantsRev: 2,
      scenesRev: 9,
      chapters: [
        {
          id: DISPLAY_CHAPTER_ID,
          name: 'Chapter 1',
          order: 0,
          createdAt,
          updatedAt: daysAgoIso(0, 1),
        },
        {
          id: DISPLAY_CHAPTER_TWO_ID,
          name: 'Chapter 2',
          order: 1,
          createdAt: daysAgoIso(30),
          updatedAt: daysAgoIso(30),
        },
      ],
      locations: [
        {
          id: DISPLAY_LOCATION_ID,
          chapterId: DISPLAY_CHAPTER_ID,
          name: 'Flooded crypt',
          order: 0,
          grid: { unit: 'ft', size: 5 },
          background: 'stone-dark',
          scenes: [
            { sceneId: DISPLAY_LOCATION_HALL_ID, x: 0, y: 0 },
            { sceneId: DISPLAY_LOCATION_CORRIDOR_ID, x: 24, y: 0 },
            { sceneId: DISPLAY_LOCATION_EAST_ID, x: 24, y: 8 },
          ],
          createdAt,
          updatedAt: daysAgoIso(0, 1),
        },
      ],
      sceneOrder: [
        DISPLAY_SCENE_ID,
        DISPLAY_SCENE_TWO_ID,
        DISPLAY_LOCATION_HALL_ID,
        DISPLAY_LOCATION_CORRIDOR_ID,
        DISPLAY_LOCATION_EAST_ID,
      ],
      activeSceneId: DISPLAY_SCENE_ID,
      members: [
        {
          id: DISPLAY_GM_MEMBER,
          uid: account.user.uid,
          role: 'gm',
          displayName: 'Visual Tester',
          joinedAt: createdAt,
        },
        {
          id: DISPLAY_PLAYER_MEMBER,
          uid: player.user.uid,
          role: 'player',
          displayName: 'Anya Petrova',
          joinedAt: daysAgoIso(35),
        },
      ],
      grants: [
        {
          id: seedId('g', 9101),
          memberId: DISPLAY_PLAYER_MEMBER,
          characterId: DISPLAY_PC_CHARACTER,
          mode: 'sheet',
          permissions: PARTY_PERMISSIONS,
          kind: 'pc',
          active: true,
          visibleToPlayers: false,
          updatedAt: daysAgoIso(35),
        },
        {
          id: seedId('g', 9102),
          memberId: DISPLAY_GM_MEMBER,
          characterId: DISPLAY_NPC_CHARACTER,
          mode: 'sheet',
          permissions: PARTY_PERMISSIONS,
          kind: 'npc',
          active: false,
          visibleToPlayers: true,
          updatedAt: daysAgoIso(35),
        },
      ],
      invite: null,
      settings: {
        playersSeeRoster: true,
        playersSeeOtherCharacters: true,
        playersSeeHandouts: true,
        playersSeeJournal: true,
        defaultGrant: { mode: 'sheet', permissions: PARTY_PERMISSIONS },
      },
      display: {
        hash,
        createdAt: displayCreatedAt,
        expiresAt: null,
      },
    },
    { sessions: [] },
  );

  const scene = {
    v: 5,
    id: DISPLAY_SCENE_ID,
    name: 'Bridge over the canyon',
    grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
    background: 'stone-dark',
    visibleToPlayers: true,
    chapterId: DISPLAY_CHAPTER_ID,
    primitives: [
      {
        id: seedId('sp', 9201),
        kind: 'rect',
        role: 'water',
        opacity: 1,
        x: 0,
        y: 10,
        w: 24,
        h: 2.5,
      },
      {
        id: seedId('sp', 9202),
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 2,
        y: 7,
        w: 11,
        h: 2.5,
        label: 'Bridge',
      },
      {
        id: seedId('sp', 9203),
        kind: 'polygon',
        role: 'hazard',
        opacity: 0.9,
        points: [
          { x: 14, y: 9 },
          { x: 18, y: 9 },
          { x: 18, y: 12 },
          { x: 14, y: 12 },
        ],
        label: 'Difficult terrain',
      },
      {
        id: seedId('sp', 9204),
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        width: 0.35,
        points: [
          { x: 15, y: 4 },
          { x: 21, y: 4 },
          { x: 22, y: 5.5 },
        ],
      },
      {
        id: seedId('sp', 9205),
        kind: 'label',
        x: 4,
        y: 3,
        text: 'Canyon',
        opacity: 1,
      },
      {
        id: seedId('sp', 9206),
        kind: 'ellipse',
        role: 'decor',
        opacity: 0.7,
        cx: 19,
        cy: 8,
        rx: 2,
        ry: 1.5,
      },
    ],
    tokens: [
      {
        id: DISPLAY_TOKEN_PC,
        kind: 'pc',
        memberId: DISPLAY_PLAYER_MEMBER,
        characterId: DISPLAY_PC_CHARACTER,
        label: 'Mira Voss',
        x: 6,
        y: 8,
        size: 1,
        visible: true,
        showHp: true,
      },
      {
        id: DISPLAY_TOKEN_ENEMY,
        kind: 'enemy',
        characterId: DISPLAY_NPC_CHARACTER,
        label: 'Harpy A',
        x: 15,
        y: 4,
        size: 1,
        visible: true,
        showHp: true,
      },
      {
        id: DISPLAY_TOKEN_ENEMY_TWO,
        kind: 'enemy',
        label: 'Harpy B',
        x: 17.5,
        y: 6,
        size: 1,
        visible: true,
        showHp: true,
        manualVitals: { current: 12, max: 30 },
      },
      {
        id: DISPLAY_TOKEN_HIDDEN,
        kind: 'enemy',
        characterId: DISPLAY_NPC_CHARACTER,
        label: 'Shaman',
        x: 20,
        y: 2,
        size: 1,
        visible: false,
        showHp: true,
      },
      {
        id: DISPLAY_TOKEN_ALLY,
        kind: 'npc',
        characterId: DISPLAY_NPC_CHARACTER,
        label: 'Guide',
        x: 3,
        y: 5,
        size: 1,
        visible: true,
        showHp: true,
      },
    ],
    initiative: {
      enabled: true,
      round: 3,
      turnTokenId: DISPLAY_TOKEN_PC,
      entries: [
        { tokenId: DISPLAY_TOKEN_PC, value: 21 },
        { tokenId: DISPLAY_TOKEN_ENEMY, value: 19 },
        { tokenId: DISPLAY_TOKEN_ALLY, value: 18 },
        { tokenId: DISPLAY_TOKEN_ENEMY_TWO, value: 15 },
      ],
    },
    rev: 3,
    createdAt,
    updatedAt: nowIso,
  };

  const scenesDir = path.join(dataDir, 'parties', DISPLAY_PARTY_ID, 'scenes');
  fs.mkdirSync(scenesDir, { recursive: true });
  fs.writeFileSync(
    path.join(scenesDir, `${DISPLAY_SCENE_ID}.json`),
    JSON.stringify(scene, null, 2),
    'utf8',
  );

  // Сцена без главы и локации, скрытая от игроков: показывает раздел
  // «Без главы» и не меняет счётчики игрока.
  const secondScene = {
    v: 5,
    id: DISPLAY_SCENE_TWO_ID,
    name: 'Camp by the river',
    grid: { cols: 20, rows: 12, unit: 'ft', size: 5 },
    background: 'paper',
    visibleToPlayers: false,
    primitives: [
      {
        id: seedId('sp', 9301),
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 2,
        y: 2,
        w: 16,
        h: 8,
        label: 'Camp',
      },
    ],
    tokens: [],
    rev: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  fs.writeFileSync(
    path.join(scenesDir, `${DISPLAY_SCENE_TWO_ID}.json`),
    JSON.stringify(secondScene, null, 2),
    'utf8',
  );

  // Три сцены локации на общей сетке: разные размеры, один фон и клетка.
  // В «Зале» есть токен — обзор локации его не рисует, а редактор показывает.
  const locationScenes = [
    {
      v: 5,
      id: DISPLAY_LOCATION_HALL_ID,
      name: 'Hall of the drowned',
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      background: 'stone-dark',
      visibleToPlayers: false,
      locationId: DISPLAY_LOCATION_ID,
      primitives: [
        {
          id: seedId('sp', 9401),
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 1,
          y: 1,
          w: 22,
          h: 14,
          label: 'Hall',
        },
        {
          id: seedId('sp', 9402),
          kind: 'rect',
          role: 'water',
          opacity: 0.9,
          x: 0,
          y: 12,
          w: 24,
          h: 4,
        },
        {
          id: seedId('sp', 9403),
          kind: 'ellipse',
          role: 'decor',
          opacity: 0.8,
          cx: 8,
          cy: 6,
          rx: 2.5,
          ry: 1.8,
        },
        {
          id: seedId('sp', 9404),
          kind: 'label',
          x: 5,
          y: 4,
          text: 'Drowned hall',
          opacity: 1,
        },
      ],
      tokens: [
        {
          id: seedId('tk', 9401),
          kind: 'enemy',
          label: 'Drowned guard',
          x: 13,
          y: 8,
          size: 1,
          visible: true,
          showHp: true,
          manualVitals: { current: 9, max: 18 },
        },
      ],
      // Переход в соседнюю сцену той же локации: виден в редакторе и на
      // экране ведения, но не в превью, на ТВ и у игроков.
      portals: [
        {
          id: seedId('po', 9001),
          targetSceneId: DISPLAY_LOCATION_CORRIDOR_ID,
          x: 2,
          y: 13.5,
          label: 'To the corridor',
        },
      ],
      rev: 2,
      createdAt,
      updatedAt: nowIso,
    },
    {
      v: 5,
      id: DISPLAY_LOCATION_CORRIDOR_ID,
      name: 'Collapsed corridor',
      grid: { cols: 16, rows: 8, unit: 'ft', size: 5 },
      background: 'stone-dark',
      visibleToPlayers: false,
      locationId: DISPLAY_LOCATION_ID,
      primitives: [
        {
          id: seedId('sp', 9411),
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 0,
          y: 2,
          w: 16,
          h: 4,
          label: 'Corridor',
        },
        {
          id: seedId('sp', 9412),
          kind: 'rect',
          role: 'door',
          opacity: 1,
          x: 7,
          y: 2,
          w: 2,
          h: 4,
        },
        {
          id: seedId('sp', 9413),
          kind: 'label',
          x: 3,
          y: 6,
          text: 'Rubble',
          opacity: 1,
        },
      ],
      tokens: [],
      portals: [
        {
          id: seedId('po', 9002),
          targetSceneId: DISPLAY_LOCATION_HALL_ID,
          x: 2,
          y: 6.5,
          label: 'Back to the hall',
        },
      ],
      rev: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      v: 5,
      id: DISPLAY_LOCATION_EAST_ID,
      name: 'East chamber',
      grid: { cols: 16, rows: 12, unit: 'ft', size: 5 },
      background: 'stone-dark',
      visibleToPlayers: false,
      locationId: DISPLAY_LOCATION_ID,
      primitives: [
        {
          id: seedId('sp', 9421),
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 1,
          y: 1,
          w: 14,
          h: 10,
          label: 'Chamber',
        },
        {
          id: seedId('sp', 9422),
          kind: 'ellipse',
          role: 'water',
          opacity: 0.85,
          cx: 8,
          cy: 6,
          rx: 3,
          ry: 2,
        },
        {
          id: seedId('sp', 9423),
          kind: 'label',
          x: 8,
          y: 2.5,
          text: 'Shrine',
          opacity: 1,
        },
      ],
      tokens: [],
      rev: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  for (const locationScene of locationScenes) {
    fs.writeFileSync(
      path.join(scenesDir, `${locationScene.id}.json`),
      JSON.stringify(locationScene, null, 2),
      'utf8',
    );
  }

  return { account, player, partyId: DISPLAY_PARTY_ID, token };
}

/** Листы PC для ростера: id уникальны в пределах пользователя, а он у каждого проекта свой. */
const RUN_PC_ONE = 'visualrunpc1';
const RUN_PC_TWO = 'visualrunpc2';

interface RunIds {
  party: string;
  gmMember: string;
  playerMember: string;
  chapter: string;
  location: string;
  hall: string;
  corridor: string;
  east: string;
  camp: string;
  tokenPc: string;
  tokenGuard: string;
  tokenShaman: string;
  tokenGuide: string;
  tokenLurker: string;
  tokenBandit: string;
  portalHallCorridor: string;
  portalHallEast: string;
  portalCorridorHall: string;
  portalCorridorEast: string;
  portalEastCorridor: string;
  grantPcOne: string;
  grantPcTwo: string;
}

/** id стола/сцен/токенов/переходов для проекта: у каждого проекта свой стол. */
function runIds(base: number): RunIds {
  return {
    party: seedId('p', base + 1),
    gmMember: seedId('m', base + 1),
    playerMember: seedId('m', base + 2),
    chapter: seedId('ch', base + 1),
    location: seedId('loc', base + 1),
    hall: seedId('sc', base + 1),
    corridor: seedId('sc', base + 2),
    east: seedId('sc', base + 3),
    camp: seedId('sc', base + 4),
    tokenPc: seedId('tk', base + 1),
    tokenGuard: seedId('tk', base + 2),
    tokenShaman: seedId('tk', base + 3),
    tokenGuide: seedId('tk', base + 4),
    tokenLurker: seedId('tk', base + 5),
    tokenBandit: seedId('tk', base + 6),
    portalHallCorridor: seedId('po', base + 1),
    portalHallEast: seedId('po', base + 2),
    portalCorridorHall: seedId('po', base + 3),
    portalCorridorEast: seedId('po', base + 4),
    portalEastCorridor: seedId('po', base + 5),
    grantPcOne: seedId('g', base + 1),
    grantPcTwo: seedId('g', base + 2),
  };
}

interface RunProjectFixtures {
  account: VisualAccount;
  player: VisualAccount;
  partyId: string;
  token: string;
}

/**
 * ─── LANDMARK: GM RUN FIXTURES ────────────────────────────────────────────
 * Отдельный стол для экрана ведения на каждый host-проект (`desktop`,
 * `mobile`, `tablet`): свои аккаунт мастера, игрок (проверка отказа «только
 * мастеру»), локация из трёх сцен с переходами, PC-токен из ростера, враги с
 * ручными виталиями, скрытый токен и включённая инициатива. Отдельный от
 * `visual-display`, потому что ведение переключает активную сцену и сохраняет
 * live-правки: на общем столе это гонялось бы со снимками редактора, ТВ и
 * игрока, а проекты Playwright идут параллельно.
 *
 * Сцены пишутся в data-dir напрямую (как у display): id сцен и переходов
 * известны только сиду, а ТВ-ссылка должна быть настоящей — её токен
 * выводится тем же HMAC, что и у display, и проверяется публичной страницей.
 */
async function seedRunFixtures(
  baseURL: string,
  fixtures: GameVisualFixture[],
  projects: string[],
): Promise<Record<string, RunProjectFixtures> | null> {
  const dataDir = process.env.DCS_VISUAL_DATA_DIR;
  if (!dataDir) {
    console.log(
      '[visual] /tables/<id>/run: DCS_VISUAL_DATA_DIR не задан — сценарии ведения пропущены',
    );
    return null;
  }
  const fixture =
    fixtures.find((item) => item.defaultStatus !== 'test') ?? fixtures[0];
  if (!fixture) return null;
  const hostProjects = projects.filter((name) =>
    ['desktop', 'mobile', 'tablet'].includes(name),
  );
  if (hostProjects.length === 0) return null;

  const systemId = fixture.pluginId;
  const template = fixture.character;
  const nowIso = daysAgoIso(0);
  const createdAt = daysAgoIso(40);
  const displayCreatedAt = '2026-01-01T00:00:00.000Z';
  const result: Record<string, RunProjectFixtures> = {};

  for (const [index, projectName] of hostProjects.entries()) {
    const ids = runIds(9100 + index * 100);
    const account = await seedAccount(baseURL, `visual-run-${projectName}`, {
      withCharacters: false,
      fixtures,
    });
    const player = await seedAccount(
      baseURL,
      `visual-run-${projectName}-player`,
      { withCharacters: false, fixtures },
    );
    seedSyntheticCharacter(dataDir, player.user.uid, {
      id: RUN_PC_ONE,
      name: 'Mira Voss',
      systemId,
      character: template,
    });
    seedSyntheticCharacter(dataDir, player.user.uid, {
      id: RUN_PC_TWO,
      name: 'Kael Rourke',
      systemId,
      character: template,
    });
    const { token, hash } = displayTokenFor(ids.party, displayCreatedAt);

    partyFiles(
      dataDir,
      {
        v: 3,
        id: ids.party,
        name: 'The Sunken Vault',
        description: '',
        systemId,
        ownerUid: account.user.uid,
        createdAt,
        updatedAt: daysAgoIso(0, 1),
        rev: 2,
        grantsRev: 2,
        scenesRev: 9,
        chapters: [
          {
            id: ids.chapter,
            name: 'Chapter 1',
            order: 0,
            createdAt,
            updatedAt: daysAgoIso(0, 1),
          },
        ],
        locations: [
          {
            id: ids.location,
            chapterId: ids.chapter,
            name: 'Flooded crypt',
            order: 0,
            grid: { unit: 'ft', size: 5 },
            background: 'stone-dark',
            scenes: [
              { sceneId: ids.hall, x: 0, y: 0 },
              { sceneId: ids.corridor, x: 24, y: 0 },
              { sceneId: ids.east, x: 24, y: 8 },
            ],
            createdAt,
            updatedAt: daysAgoIso(0, 1),
          },
        ],
        sceneOrder: [ids.hall, ids.corridor, ids.east, ids.camp],
        activeSceneId: ids.hall,
        members: [
          {
            id: ids.gmMember,
            uid: account.user.uid,
            role: 'gm',
            displayName: 'Visual Tester',
            joinedAt: createdAt,
          },
          {
            id: ids.playerMember,
            uid: player.user.uid,
            role: 'player',
            displayName: 'Anya Petrova',
            joinedAt: daysAgoIso(35),
          },
        ],
        grants: [
          {
            id: ids.grantPcOne,
            memberId: ids.playerMember,
            characterId: RUN_PC_ONE,
            mode: 'sheet',
            permissions: PARTY_PERMISSIONS,
            kind: 'pc',
            active: true,
            visibleToPlayers: false,
            updatedAt: daysAgoIso(35),
          },
          {
            id: ids.grantPcTwo,
            memberId: ids.playerMember,
            characterId: RUN_PC_TWO,
            mode: 'sheet',
            permissions: PARTY_PERMISSIONS,
            kind: 'pc',
            active: true,
            visibleToPlayers: false,
            updatedAt: daysAgoIso(35),
          },
        ],
        invite: null,
        settings: {
          playersSeeRoster: true,
          playersSeeOtherCharacters: true,
          playersSeeHandouts: true,
          playersSeeJournal: true,
          defaultGrant: { mode: 'sheet', permissions: PARTY_PERMISSIONS },
        },
        display: {
          hash,
          createdAt: displayCreatedAt,
          expiresAt: null,
        },
      },
      { sessions: [] },
    );

    const scenesDir = path.join(dataDir, 'parties', ids.party, 'scenes');
    fs.mkdirSync(scenesDir, { recursive: true });

    const hall = {
      v: 5,
      id: ids.hall,
      name: 'Hall of the drowned',
      grid: { cols: 24, rows: 16, unit: 'ft', size: 5 },
      background: 'stone-dark',
      visibleToPlayers: false,
      locationId: ids.location,
      primitives: [
        {
          id: seedId('sp', 9501),
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 1,
          y: 1,
          w: 22,
          h: 14,
          label: 'Hall',
        },
        {
          id: seedId('sp', 9502),
          kind: 'rect',
          role: 'water',
          opacity: 0.9,
          x: 0,
          y: 12,
          w: 24,
          h: 4,
        },
        {
          id: seedId('sp', 9503),
          kind: 'ellipse',
          role: 'decor',
          opacity: 0.8,
          cx: 8,
          cy: 6,
          rx: 2.5,
          ry: 1.8,
        },
        {
          id: seedId('sp', 9504),
          kind: 'label',
          x: 5,
          y: 4,
          text: 'Drowned hall',
          opacity: 1,
        },
        {
          id: seedId('sp', 9505),
          kind: 'polyline',
          role: 'wall',
          opacity: 1,
          width: 0.35,
          points: [
            { x: 15, y: 4 },
            { x: 21, y: 4 },
            { x: 22, y: 5.5 },
          ],
        },
      ],
      tokens: [
        {
          id: ids.tokenPc,
          kind: 'pc',
          memberId: ids.playerMember,
          characterId: RUN_PC_ONE,
          label: 'Mira Voss',
          x: 6,
          y: 8,
          size: 1,
          visible: true,
          showHp: true,
        },
        {
          id: ids.tokenGuard,
          kind: 'enemy',
          label: 'Drowned guard',
          x: 13,
          y: 8,
          size: 1,
          visible: true,
          showHp: true,
          manualVitals: { current: 9, max: 18 },
        },
        {
          id: ids.tokenShaman,
          kind: 'enemy',
          label: 'Shaman',
          x: 20,
          y: 2,
          size: 1,
          visible: false,
          showHp: true,
          manualVitals: { current: 12, max: 30 },
        },
        {
          id: ids.tokenGuide,
          kind: 'npc',
          label: 'Guide',
          x: 3,
          y: 5,
          size: 1,
          visible: true,
          showHp: true,
          manualVitals: { current: 7, max: 10 },
        },
      ],
      portals: [
        {
          id: ids.portalHallCorridor,
          targetSceneId: ids.corridor,
          x: 2,
          y: 13.5,
          label: 'To the corridor',
        },
        {
          id: ids.portalHallEast,
          targetSceneId: ids.east,
          x: 20,
          y: 13.5,
          label: 'To the east chamber',
        },
      ],
      initiative: {
        enabled: true,
        round: 2,
        turnTokenId: ids.tokenPc,
        entries: [
          { tokenId: ids.tokenPc, value: 21 },
          { tokenId: ids.tokenGuard, value: 15 },
          { tokenId: ids.tokenGuide, value: 12 },
        ],
      },
      rev: 3,
      createdAt,
      updatedAt: nowIso,
    };

    const corridor = {
      v: 5,
      id: ids.corridor,
      name: 'Collapsed corridor',
      grid: { cols: 16, rows: 8, unit: 'ft', size: 5 },
      background: 'stone-dark',
      visibleToPlayers: false,
      locationId: ids.location,
      primitives: [
        {
          id: seedId('sp', 9511),
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 0,
          y: 2,
          w: 16,
          h: 4,
          label: 'Corridor',
        },
        {
          id: seedId('sp', 9512),
          kind: 'rect',
          role: 'door',
          opacity: 1,
          x: 7,
          y: 2,
          w: 2,
          h: 4,
        },
        {
          id: seedId('sp', 9513),
          kind: 'label',
          x: 3,
          y: 6,
          text: 'Rubble',
          opacity: 1,
        },
      ],
      tokens: [
        {
          id: ids.tokenLurker,
          kind: 'enemy',
          label: 'Rubble lurker',
          x: 9,
          y: 3,
          size: 1,
          visible: true,
          showHp: true,
          manualVitals: { current: 5, max: 12 },
        },
      ],
      portals: [
        {
          id: ids.portalCorridorHall,
          targetSceneId: ids.hall,
          x: 2,
          y: 6.5,
          label: 'Back to the hall',
        },
        {
          id: ids.portalCorridorEast,
          targetSceneId: ids.east,
          x: 12,
          y: 6.5,
          label: 'To the east chamber',
        },
      ],
      rev: 2,
      createdAt,
      updatedAt: nowIso,
    };

    const east = {
      v: 5,
      id: ids.east,
      name: 'East chamber',
      grid: { cols: 16, rows: 12, unit: 'ft', size: 5 },
      background: 'stone-dark',
      visibleToPlayers: false,
      locationId: ids.location,
      primitives: [
        {
          id: seedId('sp', 9521),
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 1,
          y: 1,
          w: 14,
          h: 10,
          label: 'Chamber',
        },
        {
          id: seedId('sp', 9522),
          kind: 'ellipse',
          role: 'water',
          opacity: 0.85,
          cx: 8,
          cy: 6,
          rx: 3,
          ry: 2,
        },
        {
          id: seedId('sp', 9523),
          kind: 'label',
          x: 8,
          y: 2.5,
          text: 'Shrine',
          opacity: 1,
        },
      ],
      tokens: [],
      portals: [
        {
          id: ids.portalEastCorridor,
          targetSceneId: ids.corridor,
          x: 2,
          y: 10.5,
          label: 'Back to the corridor',
        },
      ],
      rev: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // Одиночная сцена главы без локации: в списке ведения у неё нет переходов,
    // а портал в неё из локации запрещён (другая локация/её отсутствие).
    const camp = {
      v: 5,
      id: ids.camp,
      name: 'Camp by the river',
      grid: { cols: 20, rows: 12, unit: 'ft', size: 5 },
      background: 'paper',
      visibleToPlayers: false,
      chapterId: ids.chapter,
      primitives: [
        {
          id: seedId('sp', 9531),
          kind: 'rect',
          role: 'floor',
          opacity: 1,
          x: 2,
          y: 2,
          w: 16,
          h: 8,
          label: 'Camp',
        },
      ],
      tokens: [
        {
          id: ids.tokenBandit,
          kind: 'enemy',
          label: 'River bandit',
          x: 10,
          y: 6,
          size: 1,
          visible: true,
          showHp: true,
          manualVitals: { current: 11, max: 20 },
        },
      ],
      rev: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    for (const scene of [hall, corridor, east, camp]) {
      fs.writeFileSync(
        path.join(scenesDir, `${scene.id}.json`),
        JSON.stringify(scene, null, 2),
        'utf8',
      );
    }
    result[projectName] = {
      account,
      player,
      partyId: ids.party,
      token,
    };
  }

  return result;
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL =
    process.env.DCS_VISUAL_BASE_URL ||
    config.projects[0]?.use?.baseURL ||
    'http://127.0.0.1:3000';

  await waitForServer(baseURL);

  const workerCount = resolveWorkerCount(config);
  // `config.rootDir` — это testDir (`tests/visual`), а не корень репозитория:
  // фикстуры же лежат в `src/games`. Поэтому берём каталог конфига.
  const projectRoot = config.configFile
    ? path.dirname(config.configFile)
    : process.cwd();
  const fixtures = await discoverGameFixtures(projectRoot);
  if (fixtures.length === 0) {
    // Хост не обязан падать из-за отсутствия игр: сеять просто нечего.
    console.warn(
      '[visual] не найдено ни одной фикстуры src/games/*/tests/fixtures/visual.ts — ' +
        'листы персонажей не посеяны',
    );
  }

  // canonical — фиксированный логин `visual-tests` (виден на /settings),
  // персонажи ему не нужны.
  const canonical = await seedAccount(baseURL, CANONICAL_USERNAME, {
    withCharacters: false,
    fixtures,
  });

  // Пустой аккаунт для снимка первого входа: без листов и столов.
  const empty = await seedAccount(baseURL, EMPTY_USERNAME, {
    withCharacters: false,
    fixtures,
  });

  // Отдельный аккаунт для сценариев создания стола: мутации не должны
  // попадать в снимки дашборда и воркерских столов.
  const tables = await seedAccount(baseURL, TABLES_USERNAME, {
    withCharacters: false,
    fixtures,
  });

  const projects = config.projects.map((project) => project.name);
  const workers: VisualAccount[] = [];
  for (const projectName of projects) {
    for (let index = 0; index < workerCount; index += 1) {
      workers.push(
        await seedAccount(
          baseURL,
          `${CANONICAL_USERNAME}-${projectName}-w${index + 1}`,
          { withCharacters: true, fixtures },
        ),
      );
    }
  }

  // Гостевые снимки /share — со своего аккаунта: очистка истории в
  // `history.spec` не должна менять то, что видит гость.
  const guest = await seedAccount(baseURL, `${CANONICAL_USERNAME}-guest`, {
    withCharacters: true,
    fixtures,
  });

  seedShareFixtures([...workers, guest]);
  seedHistoryFixtures([...workers, guest]);
  const partiesSeeded = seedPartyFixtures(
    workers,
    projects,
    workerCount,
    fixtures,
  );
  const displayFixtures = await seedDisplayFixtures(baseURL, fixtures);
  const runFixtures = await seedRunFixtures(baseURL, fixtures, projects);

  const adminFixtures = await seedAdminFixtures(baseURL, fixtures);

  const state: VisualStateFile = {
    baseURL,
    canonical,
    empty,
    tables,
    workers,
    projects,
    workersPerProject: workerCount,
    partiesSeeded,
    guest,
    ...(displayFixtures
      ? {
          display: displayFixtures.account,
          displayPlayer: displayFixtures.player,
          displayParty: {
            id: displayFixtures.partyId,
            token: displayFixtures.token,
          },
        }
      : {}),
    ...(runFixtures ? { runs: runFixtures } : {}),
    ...(adminFixtures?.admin ? { admin: adminFixtures.admin } : {}),
    ...(adminFixtures?.sandboxAdmin
      ? { sandboxAdmin: adminFixtures.sandboxAdmin }
      : {}),
  };

  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');

  const seeded = fixtures
    .map((fixture) => `${fixture.pluginId}(${fixture.segment})`)
    .join(', ');
  console.log(
    `[visual] baseURL=${baseURL} canonical=${canonical.user.uid} ` +
      `игры: ${seeded} ` +
      `аккаунтов: ${workers.length} + guest ` +
      `(${projects.length} проектов × ${workerCount} воркеров) ` +
      `столы=${partiesSeeded ? 'да' : '—'} ` +
      `admin=${adminFixtures?.admin.username ?? '—'}`,
  );
}
