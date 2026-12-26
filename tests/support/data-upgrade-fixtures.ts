/**
 * Фикстуры и обвязка тестов `scripts/data-upgrade.mjs`: временный data-dir с
 * данными 0.48/0.51/0.52 (профили v8, листы входных версий, сцены v1/v2/v3/v4,
 * столы v1/v2, цели v5/v3, docs/invites/shares v1, `.trash`-тени),
 * детерминированные ключи invite/display и запуск скрипта дочерним процессом.
 *
 * Редакции не называются по именам: тест находит плагин по текущей версии
 * схемы (baseline), а входную версию 0.48 считает как `target − 1`. Так
 * сценарий остаётся host-тестом и не знает конкретных игр.
 *
 * Импортируется напрямую (`@tests/support/data-upgrade-fixtures`), как
 * `party-fixtures`: индекс кита не раздуваем.
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach } from 'vitest';

import { listGameModules } from '@/games/registry';
import { normalizePhrase } from '@/lib/security/phrase-policy';
import { hashSecret } from '@/lib/security/scrypt';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';

import { makeCharacter } from './fixtures';
import { sha256 } from './hash';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '../..');
export const UPGRADE_SCRIPT = path.join(REPO_ROOT, 'scripts/data-upgrade.mjs');

// ── детерминированные ключи и время ────────────────────────────────────────

/** Фиксированный 32-байтовый ключ invite/display (base64). */
export const INVITE_KEY_BASE64 = Buffer.alloc(32, 7).toString('base64');

/** Фиксированный секрет сессии для проверки fallback на `.session-secret`. */
export const SESSION_SECRET = '0123456789abcdef'.repeat(4);

export const FIXED_CREATED = '2026-01-01T00:00:00.000Z';
export const FIXED_UPDATED = '2026-01-02T03:04:05.000Z';
export const INVITE_CREATED = '2026-02-01T00:00:00.000Z';
export const DISPLAY_CREATED = '2026-02-02T00:00:00.000Z';
export const INVITE_EXPIRES = '2026-03-01T00:00:00.000Z';

export const PROFILE_EMAIL = 'Legacy.Hero@Example.com';
/** Ожидаемый username после `email → username` (normalizeLogin). */
export const PROFILE_EMAIL_USERNAME = 'legacy.hero@example.com';
export const PROFILE_PLAINTEXT_PHRASE =
  'amber bronze copper delta echo foxtrot';
export const PROFILE_PASSWORD = 'legacy-pass-1234';
export const SCRYPT_PHRASE = 'harbor ivory jasper kernel lantern meadow';
export const SCRYPT_PASSWORD = 'keeper-pass-1234';

// ── редакции: целевые версии из реестра, вход — target − 1 ────────────────

export interface SystemFixture {
  readonly systemId: string;
  readonly inputVersion: number;
  readonly targetVersion: number;
}

let cachedSystems: SystemFixture[] | null = null;

/** Установленные плагины с их текущими (baseline) версиями схемы. */
export function upgradeSystems(): SystemFixture[] {
  if (cachedSystems) return cachedSystems;
  cachedSystems = listGameModules()
    .map((gameModule) => ({
      systemId: String(gameModule.id),
      targetVersion: gameModule.schemaVersion,
      inputVersion: gameModule.schemaVersion - 1,
    }))
    .sort((left, right) =>
      left.targetVersion === right.targetVersion
        ? left.systemId.localeCompare(right.systemId)
        : left.targetVersion - right.targetVersion,
    );
  return cachedSystems;
}

/** Плагин, у которого выборы развилок живут в `rankChoices` (baseline 11). */
export function rankSystem(): SystemFixture {
  const system = upgradeSystems().find((item) => item.targetVersion === 11);
  if (!system) throw new Error('В сборке нет плагина с целевой версией 11.');
  return system;
}

/** Плагин без DH1-специфики (первый по порядку). */
export function plainSystem(): SystemFixture {
  const system = upgradeSystems().find((item) => item.targetVersion !== 11);
  if (!system) throw new Error('В сборке нет обычного плагина.');
  return system;
}

/** id узлов графа рангов для фикстуры: `${systemId}/core/rank/...`. */
export function rankIds(systemId: string) {
  return {
    scholar: `${systemId}/core/rank/adept-scholar`,
    scribe: `${systemId}/core/rank/adept-scribe`,
    inditor: `${systemId}/core/rank/adept-inditor`,
    comptroller: `${systemId}/core/rank/adept-comptroller`,
    lexographer: `${systemId}/core/rank/adept-lexographer`,
    chirurgeon: `${systemId}/core/rank/adept-chirurgeon`,
  };
}

// ── ключи и производные invite/display (формулы runtime) ──────────────────

export interface KeyOptions {
  /** Явный ключ base64 (как `--invite-key`/`DCS_INVITE_KEY`). */
  readonly inviteKeyBase64?: string;
  /** Секрет сессии (как `.session-secret`/`DCS_SESSION_SECRET`). */
  readonly sessionSecret?: string;
}

function hmac(key: Buffer, text: string): Buffer {
  return crypto.createHmac('sha256', key).update(text).digest();
}

function crockfordFromDigest(digest: Buffer, length: number): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let body = '';
  for (let index = 0; index < length; index += 1) {
    body += alphabet[digest[index] % alphabet.length];
  }
  return body;
}

export function keyMaterial(options: KeyOptions = {}): {
  inviteKey: Buffer;
  displayKey: Buffer;
} {
  if (options.inviteKeyBase64) {
    const base = Buffer.from(options.inviteKeyBase64, 'base64');
    return { inviteKey: base, displayKey: hmac(base, 'display:key') };
  }
  if (options.sessionSecret) {
    const secret = Buffer.from(options.sessionSecret, 'utf8');
    return {
      inviteKey: hmac(secret, 'party-invite:key'),
      displayKey: hmac(secret, 'display:key'),
    };
  }
  // По умолчанию — явный ключ (как DCS_INVITE_KEY в тестах), а не секрет сессии:
  // так фикстура не зависит от файла `.session-secret`.
  return keyMaterial({ inviteKeyBase64: INVITE_KEY_BASE64 });
}

/** Ожидаемый `invite.hash` для производного common-кода. */
export function derivedInviteHash(
  partyId: string,
  createdAt: string,
  options: KeyOptions = {},
): string {
  const { inviteKey } = keyMaterial(options);
  const digest = hmac(inviteKey, `party-invite:code:${partyId}:${createdAt}`);
  const code = crockfordFromDigest(digest, 8);
  return hmac(inviteKey, `party-invite:${code}`).toString('hex');
}

/** Ожидаемый `display.hash` (SHA-256 сгруппированного токена). */
export function derivedDisplayHash(
  partyId: string,
  createdAt: string,
  options: KeyOptions = {},
): string {
  const { displayKey } = keyMaterial(options);
  const digest = hmac(displayKey, `display:token:${partyId}:${createdAt}`);
  const body = crockfordFromDigest(digest, 16);
  const token = body.match(/.{4}/g)!.join('-');
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Детерминированный id главы из папки сцены — та же формула, что в
 * `scripts/data-upgrade.mjs`: `ch_` + 10 Crockford-символов
 * SHA-256(`partyId + "\0" + folder`).
 */
export function chapterIdForFolder(partyId: string, folder: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${partyId}\u0000${folder}`, 'utf8')
    .digest();
  return `ch_${crockfordFromDigest(digest, 10)}`;
}

// ── запуск скрипта ──────────────────────────────────────────────────────────

export interface UpgradeRun {
  status: number | null;
  stdout: string;
  stderr: string;
  signal: NodeJS.Signals | null;
}

export interface RunOptions {
  /** Переменные для дочернего процесса; `undefined` удаляет переменную. */
  env?: Record<string, string | undefined>;
  cwd?: string;
}

/**
 * Запустить `scripts/data-upgrade.mjs` с чистым окружением: DCS_DATA_DIR,
 * DCS_INVITE_KEY и DCS_SESSION_SECRET не наследуются, чтобы тест не зависел
 * от соседних сценариев и переменных окружения раннера.
 */
export function runUpgrade(
  args: string[],
  options: RunOptions = {},
): UpgradeRun {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.DCS_DATA_DIR;
  delete env.DCS_INVITE_KEY;
  delete env.DCS_SESSION_SECRET;
  delete env.DCS_HISTORY_MAX_BYTES;
  delete env.DCS_BACKUP_DIR;
  delete env.DCS_AUTO_UPGRADE;
  for (const [key, value] of Object.entries(options.env ?? {})) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  const result = spawnSync(process.execPath, [UPGRADE_SCRIPT, ...args], {
    cwd: options.cwd ?? REPO_ROOT,
    env,
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    signal: result.signal ?? null,
  };
}

export interface UpgradeJsonRun extends UpgradeRun {
  json: Record<string, any>;
}

/** Запуск с `--json`: stdout разбирается как отчёт. */
export function runUpgradeJson(
  args: string[],
  options: RunOptions = {},
): UpgradeJsonRun {
  const run = runUpgrade([...args, '--json'], options);
  let json: Record<string, any> = {};
  try {
    json = JSON.parse(run.stdout) as Record<string, any>;
  } catch {
    json = {};
  }
  return { ...run, json };
}

// ── временный каталог и файловые утилиты ───────────────────────────────────

export interface UpgradeWorkspace {
  readonly root: string;
  readonly dataDir: string;
}

export function createUpgradeWorkspace(): UpgradeWorkspace {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-upgrade-'));
  return { root, dataDir: path.join(root, 'data') };
}

export function removeWorkspace(root: string | undefined | null): void {
  if (!root) return;
  fs.rmSync(root, { recursive: true, force: true });
}

export function writeJsonFile(
  filePath: string,
  data: unknown,
  options: { mode?: number } = {},
): string {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data), { mode: options.mode });
  return filePath;
}

export function writeTextFile(
  filePath: string,
  content: string,
  options: { mode?: number } = {},
): string {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, { mode: options.mode });
  return filePath;
}

export function readJsonFile<T = Record<string, unknown>>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

export function fileExists(filePath: string): boolean {
  return fs.existsSync(filePath);
}

export interface SnapshotEntry {
  readonly path: string;
  readonly type: 'file' | 'dir';
  readonly mode: number;
  readonly content: string | null;
}

/** Полный снимок дерева (пути, типы, mode, содержимое) для «ничего не писалось». */
export function snapshotTree(root: string): SnapshotEntry[] {
  const entries: SnapshotEntry[] = [];
  const walk = (current: string): void => {
    for (const entry of fs
      .readdirSync(current, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name))) {
      const absolute = path.join(current, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      const mode = fs.statSync(absolute).mode & 0o777;
      if (entry.isDirectory()) {
        entries.push({ path: relative, type: 'dir', mode, content: null });
        walk(absolute);
      } else {
        entries.push({
          path: relative,
          type: 'file',
          mode,
          content: fs.readFileSync(absolute).toString('base64'),
        });
      }
    }
  };
  walk(root);
  return entries;
}

export function userPath(
  dataDir: string,
  uid: string,
  file = 'user.json',
): string {
  return path.join(dataDir, 'users', uid, file);
}

export function characterPath(
  dataDir: string,
  uid: string,
  bucket: 'characters' | 'archive' | 'trash',
  characterId: string,
): string {
  return path.join(dataDir, 'users', uid, bucket, `${characterId}.json`);
}

export function partyPath(
  dataDir: string,
  partyId: string,
  file = 'party.json',
): string {
  return path.join(dataDir, 'parties', partyId, file);
}

export function scenePath(
  dataDir: string,
  partyId: string,
  sceneId: string,
): string {
  return path.join(dataDir, 'parties', partyId, 'scenes', `${sceneId}.json`);
}

// ── общие хуки и аргументы тестов ──────────────────────────────────────────

export const SHADOW_SUFFIX = '2026-01-01T00-00-00-000Z-abc123';

/**
 * Временный data-dir на каждый тест: beforeEach создаёт, afterEach удаляет.
 * Общий для тестов скрипта, чтобы не копировать обвязку и не плодить клоны.
 */
export function setupUpgradeWorkspace(): {
  readonly workspace: UpgradeWorkspace;
} {
  // Один стабильный объект: тест деструктурирует `workspace` один раз, а
  // beforeEach подменяет пути. Getter здесь не подошёл бы — деструктуризация
  // зафиксировала бы первый каталог и тесты делили бы состояние.
  const workspace = { root: '', dataDir: '' };
  beforeEach(() => {
    const next = createUpgradeWorkspace();
    workspace.root = next.root;
    workspace.dataDir = next.dataDir;
  });
  afterEach(() => {
    removeWorkspace(workspace.root);
  });
  return { workspace };
}

/** Аргументы запуска сценария: режим, data-dir и (по умолчанию) ключ. */
export function upgradeArgs(
  dataDir: string,
  mode: '--apply' | '--dry-run',
  options: { key?: boolean } = {},
): string[] {
  return [
    mode,
    '--data-dir',
    dataDir,
    ...(options.key === false ? [] : ['--invite-key', INVITE_KEY_BASE64]),
  ];
}

/** Профиль уже на baseline v9 — фон для тестов листов/столов. */
export function seedBaselineUser(
  workspace: UpgradeWorkspace,
  uid: string,
): void {
  const user = {
    schemaVersion: 9,
    uid,
    username: `user-${uid.slice(0, 4)}`,
    displayName: 'User',
    passwordHash: 'hash',
    role: 'user',
    isBlocked: false,
    emailOtpEnabled: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };
  writeJsonFile(userPath(workspace.dataDir, uid), user);
}

/** Записать legacy-лист в каталог пользователя; вернуть путь файла. */
export function seedLegacySheetAt(
  workspace: UpgradeWorkspace,
  uid: string,
  system: SystemFixture,
  id: string,
  overrides: Record<string, unknown> = {},
  bucket: 'characters' | 'archive' | 'trash' = 'characters',
): string {
  const file = characterPath(workspace.dataDir, uid, bucket, id);
  writeJsonFile(file, makeLegacySheet(system, { ...overrides, id }));
  return file;
}

// ── профили ─────────────────────────────────────────────────────────────────

let cachedPasswordHash: string | null = null;
let cachedPhraseHash: string | null = null;

/** scrypt-хэш пароля «хранителя» (создаётся один раз на процесс). */
export function scryptPasswordHash(): string {
  if (!cachedPasswordHash) cachedPasswordHash = hashSecret(SCRYPT_PASSWORD);
  return cachedPasswordHash;
}

/** scrypt-хэш recovery-фразы «хранителя» (создаётся один раз на процесс). */
export function scryptPhraseHash(): string {
  if (!cachedPhraseHash) {
    cachedPhraseHash = hashSecret(normalizePhrase(SCRYPT_PHRASE));
  }
  return cachedPhraseHash;
}

/** Профиль v8 с email-логином (без username), sha256-паролем и plaintext-фразой. */
export function makeLegacyProfile8(
  uid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 8,
    uid,
    email: PROFILE_EMAIL,
    displayName: 'Legacy Hero',
    passwordHash: sha256(PROFILE_PASSWORD),
    role: 'user',
    isBlocked: false,
    emailOtpEnabled: false,
    createdAt: FIXED_CREATED,
    updatedAt: FIXED_UPDATED,
    originalFirebaseId: 'legacy-firebase-doc',
    migratedFromUid: 'legacy-firebase-uid',
    migratedFromAt: FIXED_UPDATED,
    migratedFromEmail: 'legacy.owner@example.com',
    recoveryPhrase: PROFILE_PLAINTEXT_PHRASE,
    ...overrides,
  };
}

/**
 * Профиль v8 с логином и уже scrypt-кредами: проверяет, что username не
 * перетирается email, а scrypt-хэши не трогаются.
 */
export function makeScryptProfile8(
  uid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 8,
    uid,
    username: 'Keeper@Example.com',
    displayName: 'Keeper',
    passwordHash: scryptPasswordHash(),
    recoveryPhrase: scryptPhraseHash(),
    role: 'admin',
    isBlocked: false,
    emailOtpEnabled: false,
    createdAt: FIXED_CREATED,
    updatedAt: FIXED_UPDATED,
    ...overrides,
  };
}

// ── листы ───────────────────────────────────────────────────────────────────

export interface SheetOverrides {
  readonly id?: string;
  readonly name?: string;
  readonly rankChoices?: Record<string, string>;
  readonly advancedPath?: string | null;
  readonly alternatePath?: string | null;
  readonly [key: string]: unknown;
}

/** Лист 0.48: текущие baseline-дефолты плагина, откатанные на входную версию. */
export function makeLegacySheet(
  system: SystemFixture,
  overrides: SheetOverrides = {},
): Record<string, unknown> {
  const isRank = system.targetVersion === 11;
  const { id = 'legacy-sheet', ...rest } = overrides;
  const character = makeCharacter(system.systemId, {
    id,
    name: 'Legacy Sheet',
    ...(isRank ? { careerPath: 'Adept', totalExpSpent: 0 } : {}),
  }) as Record<string, unknown>;
  character.schemaVersion = system.inputVersion;
  character.gameSystem = 'Legacy Game System';
  character.edition = 'legacy-edition';
  character.migratedFrom = 'firebase';
  character.migratedAt = FIXED_UPDATED;
  character.migratedFromUid = 'legacy-firebase-uid';
  character.originalFirebaseId = 'legacy-firebase-doc';
  character['Document ID'] = 'legacy-document';
  character._key = 'legacy-key';
  if (isRank) {
    delete character.rankChoices;
    // 0.48-рантайм добавлял `conditions: []` при нормализации; в сохранённом
    // листе поле есть, а `createDefaults` его не содержит.
    character.conditions = [];
    character.advancedPath = 'Comptroller';
    character.alternatePath = 'Chirurgeon';
  }
  return { ...character, ...rest };
}

/** Лист уже на целевой версии (для идемпотентности/no-op). */
export function makeBaselineSheet(
  system: SystemFixture,
  id = 'baseline-sheet',
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...(makeCharacter(system.systemId, {
      id,
      name: 'Baseline Sheet',
    }) as Record<string, unknown>),
    ...overrides,
  };
}

// ── сцены ───────────────────────────────────────────────────────────────────

export const PARTY_SCENE_ID = 'sc_0000000001';
export const SECOND_SCENE_ID = 'sc_0000000002';
export const BASELINE_SCENE_ID = 'sc_0000000003';
export const TOKEN_ID = 'tk_0000000001';

const SCENE_GRID = { cols: 24, rows: 16, unit: 'ft', size: 5 };

function sceneBase(id: string, overrides: Record<string, unknown>) {
  return {
    id,
    name: 'Сцена',
    grid: { ...SCENE_GRID },
    background: 'stone-dark',
    tokens: [
      {
        id: TOKEN_ID,
        kind: 'npc',
        label: 'Стражник',
        x: 8,
        y: 8,
        size: 1,
        visible: true,
        showHp: false,
      },
    ],
    visibleToPlayers: true,
    rev: 3,
    createdAt: FIXED_CREATED,
    updatedAt: FIXED_UPDATED,
    ...overrides,
  };
}

/**
 * Сцена v1: примитивы старого формата (тип = роль/геометрия). floor/water/
 * hazard → polygon, wall/door → polyline, label остаётся меткой.
 */
export function makeSceneV1(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return sceneBase(PARTY_SCENE_ID, {
    v: 1,
    primitives: [
      {
        id: 'sp_0000000001',
        type: 'floor',
        points: [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
          { x: 5, y: 5 },
          { x: 1, y: 5 },
        ],
        label: 'Зал',
      },
      {
        id: 'sp_0000000002',
        type: 'wall',
        points: [
          { x: 1, y: 1 },
          { x: 5, y: 1 },
        ],
      },
      {
        id: 'sp_0000000003',
        type: 'door',
        points: [
          { x: 5, y: 1 },
          { x: 5, y: 3 },
        ],
      },
      {
        id: 'sp_0000000004',
        type: 'water',
        points: [
          { x: 10, y: 2 },
          { x: 12, y: 2 },
          { x: 12, y: 4 },
        ],
      },
      {
        id: 'sp_0000000005',
        type: 'hazard',
        points: [
          { x: 14, y: 6 },
          { x: 16, y: 6 },
          { x: 16, y: 8 },
        ],
      },
      {
        id: 'sp_0000000006',
        type: 'label',
        x: 3,
        y: 3,
        text: 'Вход',
      },
    ],
    ...overrides,
  });
}

/** Сцена v2: геометрия отделена от роли; формат совпадает с v3. */
export function makeSceneV2(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return sceneBase(SECOND_SCENE_ID, {
    v: 2,
    folder: 'Подземелье',
    primitives: [
      {
        id: 'sp_0000000011',
        kind: 'rect',
        role: 'floor',
        opacity: 1,
        x: 1,
        y: 1,
        w: 4,
        h: 4,
        label: 'Зал',
      },
      {
        id: 'sp_0000000012',
        kind: 'ellipse',
        role: 'water',
        opacity: 0.75,
        cx: 10,
        cy: 8,
        rx: 2,
        ry: 1,
      },
      {
        id: 'sp_0000000013',
        kind: 'polygon',
        role: 'hazard',
        opacity: 1,
        points: [
          { x: 14, y: 2 },
          { x: 18, y: 2 },
          { x: 18, y: 6 },
          { x: 14, y: 6 },
        ],
        holes: [
          [
            { x: 15, y: 3 },
            { x: 17, y: 3 },
            { x: 17, y: 5 },
          ],
        ],
      },
      {
        id: 'sp_0000000014',
        kind: 'polyline',
        role: 'wall',
        opacity: 1,
        points: [
          { x: 1, y: 6 },
          { x: 6, y: 6 },
        ],
        width: 0.24,
        dash: true,
        dashSpacing: 2,
      },
      {
        id: 'sp_0000000015',
        kind: 'label',
        x: 3,
        y: 3,
        text: 'Вход',
        opacity: 1,
        size: 1.5,
      },
    ],
    initiative: {
      enabled: true,
      round: 2,
      turnTokenId: null,
      entries: [{ tokenId: TOKEN_ID, value: 12 }],
    },
    ...overrides,
  });
}

/** Сцена v3 (вход 0.51): `folder` ещё есть, родителя главы/локации нет. */
export function makeSceneV3(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const { v: _v, ...rest } = makeSceneV2({
    id: BASELINE_SCENE_ID,
    rev: 5,
    ...overrides,
  });
  return { ...rest, v: 3 };
}

/**
 * Сцена v4 (вход 0.52): `folder` удалён, родитель — глава или локация
 * (XOR), родителя по умолчанию нет. `folder` из overrides отбрасывается: для
 * проверки ошибки «лишний folder» его добавляют явным spread после вызова.
 */
export function makeSceneV4(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const scene = makeSceneV3({
    id: BASELINE_SCENE_ID,
    rev: 5,
    ...overrides,
  });
  const { v: _v, folder: _folder, ...rest } = scene;
  return { ...rest, v: 4 };
}

/**
 * Сцена v5 (вход): поля v4 плюс порталы (по умолчанию их нет).
 * `portals` из overrides передаётся как есть; `folder` отбрасывается, как и в
 * `makeSceneV4`.
 */
export function makeSceneV5(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const scene = makeSceneV3({
    id: BASELINE_SCENE_ID,
    rev: 5,
    ...overrides,
  });
  const { v: _v, folder: _folder, ...rest } = scene;
  return { ...rest, v: 5 };
}

/**
 * Сцена v6 (вход): поля v5 плюс `path` (`points`/`closed`/`width`) и
 * `groupId`; по умолчанию новых полей нет — так выглядит сцена после шага
 * 5→6. Форма `path` здесь именно v6, а не v7: `points`/`closed`, без
 * `contours`/`fillRule`. `folder` отбрасывается, как и в `makeSceneV5`.
 */
export function makeSceneV6(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const scene = makeSceneV3({
    id: BASELINE_SCENE_ID,
    rev: 5,
    ...overrides,
  });
  const { v: _v, folder: _folder, ...rest } = scene;
  return { ...rest, v: 6 };
}

/** Группа v7-фикстуры: `arc` и `path` делят один `groupId`. */
export const V7_GROUP_ID = 'grp_0000000001';

/**
 * Сцена v7 (вход шага 7→8): `arc`, `path` с контурами L/C/A и
 * `fillRule: 'evenodd'`, группа (`arc` + `path`), портал в локации
 * `loc_0000000001` и токены с инициативой. `matrix` в v7 нет. По умолчанию
 * валидна в столе, где есть локация `loc_0000000001` и сцена-цель
 * `SECOND_SCENE_ID` в ней; для сцены без портала передайте
 * `{ locationId: undefined, portals: undefined }`, для своей геометрии —
 * `primitives` (заменяет набор целиком).
 */
export function makeSceneV7(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base = makeSceneV3({ id: BASELINE_SCENE_ID, rev: 5 });
  const { v: _v, folder: _folder, ...rest } = base;
  const primitives = [
    ...(rest.primitives as Array<Record<string, unknown>>),
    {
      id: 'sp_0000000016',
      kind: 'arc',
      role: 'wall',
      opacity: 1,
      cx: 12,
      cy: 8,
      rx: 4,
      ry: 3,
      start: 20,
      end: 200,
      closed: false,
      width: 0.5,
      label: 'Арка',
      groupId: V7_GROUP_ID,
    },
    {
      id: 'sp_0000000017',
      kind: 'path',
      role: 'decor',
      opacity: 1,
      fillRule: 'evenodd',
      width: 0.4,
      groupId: V7_GROUP_ID,
      contours: [
        {
          closed: false,
          start: { x: 1.5, y: 12.25 },
          segments: [
            {
              type: 'C',
              c1x: 3.2,
              c1y: 10.5,
              c2x: 5.1,
              c2y: 14.25,
              x: 7.3,
              y: 12.75,
            },
            { type: 'L', x: 9.5, y: 13.5 },
            {
              type: 'A',
              rx: 1.1,
              ry: 0.9,
              rotation: 20,
              largeArc: false,
              sweep: true,
              x: 11.7,
              y: 13.5,
            },
          ],
        },
        {
          closed: true,
          start: { x: 14.5, y: 9.5 },
          segments: [
            { type: 'L', x: 18.5, y: 9.5 },
            { type: 'L', x: 16.5, y: 13.25 },
          ],
        },
      ],
    },
  ];
  return {
    ...rest,
    v: 7,
    locationId: 'loc_0000000001',
    portals: [
      {
        id: 'po_0000000001',
        targetSceneId: SECOND_SCENE_ID,
        x: 2,
        y: 2,
        label: 'Выход',
      },
    ],
    primitives,
    ...overrides,
  };
}

/**
 * Сцена v8 (вход шага 8→9): та же геометрия, что у v7, плюс опциональная
 * `matrix` на фигурах/метках (по умолчанию поля нет — identity). `texture` в
 * v8 не существует: для проверки отказа передайте его через `overrides`.
 */
export function makeSceneV8(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { ...makeSceneV7(overrides), v: 8 };
}

/**
 * Сцена v9 (вход шага 9→10): геометрия и `matrix` как у v8, плюс
 * обязательная `texture` (`off` по умолчанию). `overrides` применяются
 * последними, поэтому можно задать `texture: 'soft'`, битое значение,
 * `token.groupId` (для отказного кейса v9) или другую версию.
 */
export function makeSceneV9(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ...makeSceneV8(overrides),
    v: 9,
    texture: 'off',
    ...overrides,
  };
}

/** Группа токенов v10-фикстуры: два токена делят один `groupId`. */
export const V10_TOKEN_GROUP_ID = 'grp_0000000002';

/**
 * Сцена v10 (цель): v9-поля (`texture`, `matrix`, группы примитивов) плюс
 * плоская токен-группа: первый токен и добавленный/второй делят
 * `V10_TOKEN_GROUP_ID`. Явный `overrides.tokens` заменяет набор целиком.
 */
export function makeSceneV10(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const scene = makeSceneV9(overrides);
  const rawTokens = Array.isArray(scene.tokens)
    ? (scene.tokens as Array<Record<string, unknown>>)
    : [];
  let tokens: Array<Record<string, unknown>>;
  if (overrides.tokens !== undefined) {
    tokens = rawTokens;
  } else if (rawTokens.length === 1) {
    const second = {
      id: 'tk_0000000002',
      kind: 'npc',
      label: 'Второй',
      x: 10,
      y: 8,
      size: 1,
      visible: true,
      showHp: false,
    };
    tokens = [
      { ...rawTokens[0], groupId: V10_TOKEN_GROUP_ID },
      { ...second, groupId: V10_TOKEN_GROUP_ID },
    ];
  } else if (rawTokens.length >= 2) {
    tokens = rawTokens.map((token, index) =>
      index < 2 ? { ...token, groupId: V10_TOKEN_GROUP_ID } : token,
    );
  } else {
    tokens = rawTokens;
  }
  return { ...scene, v: 10, tokens, ...overrides };
}

/**
 * Сцена v11 (целевая): v10-поля (`texture`, `matrix`, группы примитивов и
 * токенов) плюс `width` у rect/ellipse/polygon/замкнутой arc. Явный
 * `overrides.primitives` заменяет набор целиком; без него это v10-набор с
 * `width: 0.5` у первого rect — чтобы no-op проверял сохранение толщины.
 */
export function makeSceneV11(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const scene = makeSceneV10(overrides);
  const rawPrimitives = Array.isArray(scene.primitives)
    ? (scene.primitives as Array<Record<string, unknown>>)
    : [];
  const primitives =
    overrides.primitives !== undefined
      ? rawPrimitives
      : rawPrimitives.map((primitive, index) =>
          index === 0 && primitive.kind === 'rect'
            ? { ...primitive, width: 0.5 }
            : primitive,
        );
  return { ...scene, v: 11, primitives, ...overrides };
}

/**
 * Сцена v12 (текущая цель): v11-поля плюс `wallMode` у замкнутых стен. Фикстура
 * без явных режимов проверяет v12-дефолт `area`; конкретные сцены задают режим
 * через `overrides.primitives`.
 */
export function makeSceneV12(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return { ...makeSceneV11(overrides), v: 12, ...overrides };
}

// ── столы ───────────────────────────────────────────────────────────────────

export const PARTY_ID = 'p_0000000001';
export const TRASH_PARTY_ID = 'p_0000000002';
export const GM_MEMBER_ID = 'm_0000000001';
export const PLAYER_MEMBER_ID = 'm_0000000002';
export const GRANT_ID = 'g_0000000001';

export type LegacyRecordMode =
  'derived' | 'random' | 'none' | 'malformed' | Record<string, unknown>;

export interface PartyFixtureOptions extends KeyOptions {
  readonly id?: string;
  readonly ownerUid: string;
  readonly playerUid?: string;
  readonly invite?: LegacyRecordMode;
  readonly display?: LegacyRecordMode;
  readonly inviteCreatedAt?: string;
  readonly displayCreatedAt?: string;
  readonly init?: boolean;
  readonly rev?: number;
  readonly updatedAt?: string;
  readonly createdAt?: string;
  readonly scenesRev?: number;
  readonly activeSceneId?: string;
  /** Явный порядок сцен; по умолчанию — одна активная сцена. */
  readonly sceneOrder?: string[];
  /** Главы/локации v3/v4 (для makePartyV3/makePartyV4; по умолчанию пустые). */
  readonly chapters?: unknown[];
  readonly locations?: unknown[];
}

function legacyPartyRecord(
  partyId: string,
  kind: 'invite' | 'display',
  mode: LegacyRecordMode,
  createdAt: string,
  options: KeyOptions,
): unknown {
  if (mode === 'none') return kind === 'invite' ? null : undefined;
  if (mode === 'malformed') {
    return kind === 'invite'
      ? {
          hash: 'not-a-hash',
          createdAt,
          expiresAt: INVITE_EXPIRES,
          uses: 0,
          maxUses: 50,
        }
      : { hash: 'not-a-hash', createdAt };
  }
  if (mode === 'random') {
    const hash = sha256(`legacy-random-${kind}-${partyId}`);
    return kind === 'invite'
      ? { hash, createdAt, expiresAt: INVITE_EXPIRES, uses: 2, maxUses: 50 }
      : { hash, createdAt, expiresAt: null };
  }
  if (mode === 'derived') {
    if (kind === 'invite') {
      return {
        hash: derivedInviteHash(partyId, createdAt, options),
        createdAt,
        expiresAt: INVITE_EXPIRES,
        uses: 0,
        maxUses: 50,
      };
    }
    return {
      hash: derivedDisplayHash(partyId, createdAt, options),
      createdAt,
      expiresAt: null,
    };
  }
  return mode;
}

/** Стол v1 (0.48): с `initiative` и записями invite/display по выбору теста. */
export function makePartyV1(
  options: PartyFixtureOptions,
): Record<string, unknown> {
  const partyId = options.id ?? PARTY_ID;
  const ownerUid = options.ownerUid;
  const playerUid = options.playerUid;
  const createdAt = options.createdAt ?? FIXED_CREATED;
  const updatedAt = options.updatedAt ?? FIXED_UPDATED;
  const inviteCreatedAt = options.inviteCreatedAt ?? INVITE_CREATED;
  const displayCreatedAt = options.displayCreatedAt ?? DISPLAY_CREATED;
  const keyOptions: KeyOptions = {
    inviteKeyBase64: options.inviteKeyBase64,
    sessionSecret: options.sessionSecret,
  };

  const members: Record<string, unknown>[] = [
    {
      id: GM_MEMBER_ID,
      uid: ownerUid,
      role: 'gm',
      displayName: 'GM',
      joinedAt: createdAt,
    },
  ];
  const grants: Record<string, unknown>[] = [];
  if (playerUid) {
    members.push({
      id: PLAYER_MEMBER_ID,
      uid: playerUid,
      role: 'player',
      displayName: 'Player',
      joinedAt: createdAt,
    });
    grants.push({
      id: GRANT_ID,
      memberId: PLAYER_MEMBER_ID,
      characterId: 'char-player',
      mode: 'sheet',
      permissions: { ...DEFAULT_SHARE_PERMISSIONS },
      kind: 'pc',
      active: true,
      visibleToPlayers: false,
      updatedAt: createdAt,
    });
  }

  const invite = legacyPartyRecord(
    partyId,
    'invite',
    options.invite ?? 'derived',
    inviteCreatedAt,
    keyOptions,
  );
  const display = legacyPartyRecord(
    partyId,
    'display',
    options.display ?? 'derived',
    displayCreatedAt,
    keyOptions,
  );

  const base: Record<string, unknown> = {
    v: 1,
    id: partyId,
    name: 'Стол мастера',
    description: 'Кампания',
    systemId: 'test-system',
    ownerUid,
    createdAt,
    updatedAt,
    rev: options.rev ?? 7,
    grantsRev: 4,
    scenesRev: options.scenesRev ?? 2,
    activeSceneId: options.activeSceneId ?? PARTY_SCENE_ID,
    sceneOrder: options.sceneOrder ?? [options.activeSceneId ?? PARTY_SCENE_ID],
    members,
    grants,
    invite,
    settings: {
      playersSeeRoster: true,
      playersSeeOtherCharacters: false,
      playersSeeHandouts: true,
      playersSeeJournal: true,
      defaultGrant: {
        mode: 'sheet',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS },
      },
    },
  };
  if (display !== undefined) base.display = display;
  if (options.init !== false) {
    base.initiative = { round: 2, turnTokenId: null, entries: [] };
  }
  return base;
}

/** Стол v2 (вход 0.51): тот же формат без `initiative`. */
export function makePartyV2(
  options: PartyFixtureOptions,
): Record<string, unknown> {
  const party = makePartyV1({
    ...options,
    invite: options.invite ?? 'none',
    display: options.display ?? 'none',
    init: false,
  });
  return { ...party, v: 2 };
}

/**
 * Глава v3 для фикстур: id по умолчанию детерминирован из имени папки (как
 * строит миграция), но тест может задать свой id через overrides.
 */
export function makeChapter(
  name: string,
  order = 0,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> & { id: string } {
  const partyId =
    typeof overrides.partyId === 'string' ? overrides.partyId : PARTY_ID;
  const { partyId: _partyId, id: overrideId, ...rest } = overrides;
  return {
    id:
      typeof overrideId === 'string'
        ? overrideId
        : chapterIdForFolder(partyId, name),
    name,
    order,
    createdAt: FIXED_CREATED,
    updatedAt: FIXED_UPDATED,
    ...rest,
  };
}

/**
 * Локация v3/v4 для фикстур. По умолчанию — валидный v4-холст 48×32 и пустая
 * расстановка; v3-входу `cols`/`rows` можно не задавать (их достроит
 * миграция по bbox сцен).
 */
export function makeLocation(
  chapterId: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> & { id: string } {
  return {
    id: 'loc_0000000001',
    chapterId,
    name: 'Зал',
    order: 0,
    cols: 48,
    rows: 32,
    grid: { unit: 'ft', size: 5 },
    background: 'stone-dark',
    scenes: [],
    createdAt: FIXED_CREATED,
    updatedAt: FIXED_UPDATED,
    ...overrides,
  };
}

/** Стол v3 (вход 0.52): `chapters`/`locations` обязательны; холста у локаций ещё нет. */
export function makePartyV3(
  options: PartyFixtureOptions,
): Record<string, unknown> {
  const party = makePartyV2(options);
  return {
    ...party,
    v: 3,
    chapters: options.chapters ?? [],
    locations: options.locations ?? [],
  };
}

/** Стол v4 (вход 0.57): v3-структура плюс `cols`/`rows` холста у локаций. */
export function makePartyV4(
  options: PartyFixtureOptions,
): Record<string, unknown> {
  const party = makePartyV3(options);
  return { ...party, v: 4 };
}

/** Стол v5 (цель): v4 плюс `visibleToPlayers: false` у каждой локации. */
export function makePartyV5(
  options: PartyFixtureOptions,
): Record<string, unknown> {
  const party = makePartyV4(options);
  const locations = Array.isArray(party.locations)
    ? party.locations.map((location) =>
        location && typeof location === 'object'
          ? { ...location, visibleToPlayers: false }
          : location,
      )
    : [];
  return { ...party, v: 5, locations };
}

// ── docs / named invites / shares ──────────────────────────────────────────

export function makeDocsFile(): Record<string, unknown> {
  return { v: 1, rev: 2, updatedAt: FIXED_UPDATED, docs: [] };
}

export function makeInvitesFile(): Record<string, unknown> {
  return { v: 1, invites: [] };
}

export function makeSharesFile(
  uid: string,
  characterId = 'char-shared',
): Record<string, unknown> {
  return {
    version: 1,
    shares: {
      [sha256('share-token-fixture')]: {
        uid,
        characterId,
        createdAt: FIXED_CREATED,
        expiresAt: null,
        includeHistory: false,
        permissions: { ...DEFAULT_SHARE_PERMISSIONS },
      },
    },
  };
}

/** Валидная строка истории (create-маркер), чтобы проверить дописывание. */
export function historySeedLine(at = FIXED_UPDATED): string {
  return `${JSON.stringify({
    v: 1,
    id: 'seed-line',
    at,
    source: 'create',
    changes: [],
    summary: { changed: 0, added: 0, removed: 0, bulk: 0 },
  })}\n`;
}

// ── сводная 0.48-фикстура для сквозных сценариев ────────────────────────────

export interface UpgradeFixtureSeed {
  readonly uidEmail: string;
  readonly uidScrypt: string;
  readonly gmUid: string;
  readonly playerUid: string;
  readonly plain: SystemFixture;
  readonly rank: SystemFixture;
  readonly activeSheetId: string;
  readonly archiveSheetId: string;
  readonly trashSheetId: string;
  readonly rankSheetId: string;
  readonly partyId: string;
  readonly sceneV1Id: string;
}

export interface SeedOptions {
  /** `null` — не создавать `.session-secret` (проверка отсутствия ключа). */
  readonly sessionSecret?: string | null;
  readonly inviteKeyBase64?: string;
}

/**
 * Полная 0.48-фикстура: два профиля (email-логин и scrypt-креды), четыре
 * legacy-листа (active/archive/trash + DH1-выборы), стол v1 с производными
 * invite/display и сцена v1 с папкой (даёт главу при миграции),
 * docs/invites/shares v1, `.session-secret`, `.initial-admin.txt` и `.state/`
 * (для пропусков). Возвращает id и пути, которые нужны ассертам.
 */
export function seedUpgradeFixture(
  workspace: UpgradeWorkspace,
  options: SeedOptions = {},
): UpgradeFixtureSeed {
  const plain = plainSystem();
  const rank = rankSystem();
  const uidEmail = '3b4462d0-1111-4111-8111-111111111111';
  const uidScrypt = '45dd1141-2222-4222-8222-222222222222';
  const gmUid = '6f1c3a90-3333-4333-8333-333333333333';
  const playerUid = '7a2d4b01-4444-4444-8444-444444444444';
  const activeSheetId = 'char-active';
  const archiveSheetId = 'char-archive';
  const trashSheetId = 'char-trash';
  const rankSheetId = 'char-rank';
  const partyId = PARTY_ID;
  const sceneV1Id = PARTY_SCENE_ID;

  writeJsonFile(
    userPath(workspace.dataDir, uidEmail),
    makeLegacyProfile8(uidEmail),
  );
  writeJsonFile(
    userPath(workspace.dataDir, uidScrypt),
    makeScryptProfile8(uidScrypt),
  );
  writeJsonFile(
    characterPath(workspace.dataDir, uidEmail, 'characters', activeSheetId),
    makeLegacySheet(plain, { id: activeSheetId }),
  );
  writeJsonFile(
    characterPath(workspace.dataDir, uidEmail, 'archive', archiveSheetId),
    makeLegacySheet(plain, { id: archiveSheetId }),
  );
  writeJsonFile(
    characterPath(workspace.dataDir, uidEmail, 'trash', trashSheetId),
    makeLegacySheet(plain, { id: trashSheetId }),
  );
  writeJsonFile(
    characterPath(workspace.dataDir, uidScrypt, 'characters', rankSheetId),
    makeLegacySheet(rank, { id: rankSheetId }),
  );

  writeJsonFile(
    partyPath(workspace.dataDir, partyId),
    makePartyV1({
      ownerUid: gmUid,
      playerUid,
      invite: 'derived',
      display: 'derived',
      ...(options.inviteKeyBase64
        ? { inviteKeyBase64: options.inviteKeyBase64 }
        : options.sessionSecret
          ? { sessionSecret: options.sessionSecret }
          : { inviteKeyBase64: INVITE_KEY_BASE64 }),
    }),
  );
  writeJsonFile(
    scenePath(workspace.dataDir, partyId, sceneV1Id),
    makeSceneV1({ id: sceneV1Id, folder: 'Глава 1' }),
  );
  for (const file of ['notes.json', 'shared.json', 'journal.json']) {
    writeJsonFile(partyPath(workspace.dataDir, partyId, file), makeDocsFile());
  }
  writeJsonFile(
    partyPath(workspace.dataDir, partyId, 'invites.json'),
    makeInvitesFile(),
  );
  writeJsonFile(
    path.join(workspace.dataDir, 'shares.json'),
    makeSharesFile(uidEmail),
  );

  if (options.sessionSecret !== null) {
    writeTextFile(
      path.join(workspace.dataDir, '.session-secret'),
      `${options.sessionSecret ?? SESSION_SECRET}\n`,
      { mode: 0o600 },
    );
  }
  writeTextFile(
    path.join(workspace.dataDir, '.initial-admin.txt'),
    'bootstrap-admin-secret-value\n',
    { mode: 0o600 },
  );
  writeJsonFile(path.join(workspace.dataDir, '.state', 'rate-limit.json'), {
    version: 1,
    buckets: {},
  });

  return {
    uidEmail,
    uidScrypt,
    gmUid,
    playerUid,
    plain,
    rank,
    activeSheetId,
    archiveSheetId,
    trashSheetId,
    rankSheetId,
    partyId,
    sceneV1Id,
  };
}
