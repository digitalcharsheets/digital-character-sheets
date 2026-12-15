import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: DCS BACKUP SCRIPT ────────────────────────────────────────────
 * `scripts/dcs-backup.mjs` (в архиве `ops/dcs-backup.mjs`): tar/sidecar/права,
 * dry-run без записи, ротация, lock, пробелы и кириллица, понятные ошибки.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SCRIPT = path.join(ROOT, 'scripts', 'dcs-backup.mjs');
const RE = /^dcs-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z.*\.tar\.gz$/;
const SECRET = 'СЕКРЕТ-НЕ-ПЕЧАТАТЬ-7f3c';
const CLEAN = ['DCS_DATA_DIR', 'DCS_BACKUP_DIR', 'DCS_BACKUP_KEEP'];
const old = (day: string) => `dcs-backup-2026-01-${day}T00-00-00-000Z.tar.gz`;
const HELP =
  '--data-dir --out --out-dir --keep --dry-run --help DCS_DATA_DIR DCS_BACKUP_DIR DCS_BACKUP_KEEP ops/dcs-backup.mjs scripts/dcs-backup.mjs cron .session-secret'.split(
    ' ',
  );
const tarProbe = spawnSync('tar', ['--version'], { encoding: 'utf8' });
const hasTar = !tarProbe.error && tarProbe.status === 0;
if (!hasTar)
  console.warn(
    'dcs-backup-script.test.ts: tar недоступен — тесты архива пропущены',
  );

// ── инфраструктура: временные каталоги, запуск, фикстуры ─────────────────────

type Env = Record<string, string | undefined>;
const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix = 'dcs-backup-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

function run(args: string[], env: Env = {}, cwd = ROOT) {
  const full: NodeJS.ProcessEnv = { ...process.env };
  for (const key of CLEAN) delete full[key];
  for (const [k, v] of Object.entries(env)) if (v !== undefined) full[k] = v;
  const opts = { cwd, env: full, encoding: 'utf8' as const, timeout: 30_000 };
  const r = spawnSync(process.execPath, [SCRIPT, ...args], opts);
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

const cli = (d: string, o: string, ...r: string[]) =>
  ['--data-dir', d, '--out', o].concat(r);

function put(base: string, rel: string, content: string, mode?: number): void {
  const file = path.join(base, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, mode ? { mode } : undefined);
}

function seed(dataDir: string): void {
  put(dataDir, 'users/u1/user.json', '{"uid":"u1"}\n');
  put(dataDir, 'users/u1/characters/c1.json', '{"id":"c1"}\n');
  put(dataDir, 'users/u2/characters/c2.json', '{"id":"c2"}\n');
  put(dataDir, 'users/u1/archive/old.json', '{"id":"old"}\n');
  put(dataDir, 'parties/p1/party.json', '{"id":"p1"}\n');
  put(dataDir, '.session-secret', `${SECRET}-session\n`, 0o600);
  put(dataDir, '.totp-key', `${SECRET}-totp\n`, 0o600);
  put(dataDir, '.initial-admin.txt', `admin ${SECRET}\n`, 0o600);
  put(dataDir, '.instance.lock', '{"pid":1}\n');
}

function fixture(root = tempDir()) {
  const dataDir = path.join(root, 'data');
  const outDir = path.join(root, 'backups');
  seed(dataDir);
  return { root, dataDir, outDir };
}

/** Снимок дерева (пути, содержимое): доказательство «ничего не тронуто». */
function snapshot(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((e) => {
      const full = path.join(e.parentPath, e.name);
      const rel = path.relative(dir, full).split(path.sep).join('/');
      return e.isDirectory()
        ? `${rel}/`
        : `${rel}:${fs.readFileSync(full).toString('base64')}`;
    })
    .sort();
}

function archives(outDir: string): string[] {
  if (!fs.existsSync(outDir)) return [];
  return fs
    .readdirSync(outDir)
    .filter((name) => RE.test(name))
    .sort();
}

const sha = (file: string): string =>
  crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function tar(args: string[]): string {
  const r = spawnSync('tar', args, { encoding: 'utf8' });
  expect(r.status, r.stderr ?? '').toBe(0);
  return r.stdout ?? '';
}

const tarList = (archive: string): string[] =>
  tar(['-tzf', archive]).split('\n').filter(Boolean);

function extract(archive: string): string {
  const dir = tempDir('dcs-backup-extract-');
  tar(['-xzf', archive, '-C', dir]);
  return dir;
}

function expectSidecar(archive: string): void {
  const text = fs.readFileSync(`${archive}.sha256`, 'utf8');
  expect(text).toBe(`${sha(archive)}  ${path.basename(archive)}\n`);
}

function seedArchive(outDir: string, name: string, mtimeMs: number): string {
  put(outDir, name, `old:${name}`);
  put(outDir, `${name}.sha256`, `${'0'.repeat(64)}  ${name}\n`);
  const date = new Date(mtimeMs);
  for (const file of [name, `${name}.sha256`]) {
    fs.utimesSync(path.join(outDir, file), date, date);
  }
  return path.join(outDir, name);
}

function expectTokens(text: string, ...tokens: string[]): void {
  for (const token of tokens) expect(text, token).toContain(token);
}

// ── тесты ────────────────────────────────────────────────────────────────────

describe('справка, аргументы и ошибки входа', () => {
  it('--help/-h: флаги, переменные, примеры; неизвестный флаг — exit 1', () => {
    const cwd = tempDir();
    for (const flag of ['--help', '-h']) {
      const r = run([flag], {}, cwd);
      expect(r.status, flag).toBe(0);
      expect(r.stderr, flag).toBe('');
      for (const token of HELP) expect(r.stdout, token).toContain(token);
    }
    expect(fs.readdirSync(cwd)).toEqual([]);

    const unknown = run(['--nope']);
    expect(unknown.status).toBe(1);
    expectTokens(unknown.stderr, 'Неизвестный аргумент: --nope', '--help');
    const noValue = run(['--data-dir']);
    expect(noValue.status).toBe(1);
    expect(noValue.stderr).toContain('Флаг --data-dir требует значение');
  });

  it('нет каталога данных — понятная ошибка, out не создаётся', () => {
    const root = tempDir();
    const out = path.join(root, 'backups');
    put(root, 'file', 'x');
    for (const dataDir of [path.join(root, 'nope'), path.join(root, 'file')]) {
      const r = run(cli(dataDir, out), {}, root);
      expect(r.status, dataDir).toBe(1);
      expect(r.stderr, dataDir).toContain('нет каталога данных');
    }
    // Дефолтный ./data отсчитывается от cwd.
    const def = run(['--out', out], {}, root);
    expect(def.status).toBe(1);
    expect(def.stderr).toContain(path.join(root, 'data'));
    expect(fs.existsSync(out)).toBe(false);
  });

  it('--keep и DCS_BACKUP_KEEP: только целое >= 1, out не создаётся', () => {
    const root = tempDir();
    const dataDir = path.join(root, 'data');
    fs.mkdirSync(dataDir);
    const out = path.join(root, 'backups');
    for (const extra of [
      ['--keep', '0'],
      ['--keep', '-1'],
      ['--keep', 'abc'],
      ['--keep=1.5'],
      ['--keep='],
    ]) {
      const r = run(cli(dataDir, out, ...extra));
      expect(r.status, extra.join(' ')).toBe(1);
      expect(r.stderr, extra.join(' ')).toContain('целым числом >= 1');
    }
    const badEnv = run(cli(dataDir, out), { DCS_BACKUP_KEEP: '0' });
    expect(badEnv.status).toBe(1);
    expect(badEnv.stderr).toContain('целым числом >= 1');
    expect(fs.existsSync(out)).toBe(false);
  });
});

describe('out внутри data-dir запрещён', () => {
  it('out=data/backups и out=data — ошибка до создания каталога', () => {
    const root = tempDir();
    const dataDir = path.join(root, 'data');
    seed(dataDir);
    const before = snapshot(dataDir);
    for (const out of [path.join(dataDir, 'backups'), dataDir]) {
      const r = run(cli(dataDir, out));
      expect(r.status, out).toBe(1);
      expect(r.stderr, out).toContain('не должен лежать внутри data-dir');
    }
    expect(snapshot(dataDir)).toEqual(before);
    expect(fs.existsSync(path.join(dataDir, 'backups'))).toBe(false);
  });
});

describe.skipIf(!hasTar)('архив, sidecar и отчёт (нужен tar)', () => {
  it('создаёт архив всего data-dir, sidecar SHA-256, права 700/600 и отчёт', () => {
    const { dataDir, outDir } = fixture();
    const before = snapshot(dataDir);
    const r = run(cli(dataDir, outDir));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toBe('');

    const names = archives(outDir);
    expect(names).toHaveLength(1);
    const name = names[0];
    const archive = path.join(outDir, name);
    expect(name).toMatch(RE);
    expect(fs.statSync(outDir).mode & 0o777).toBe(0o700);
    expect(fs.statSync(archive).mode & 0o777).toBe(0o600);
    expect(fs.statSync(`${archive}.sha256`).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(outDir).sort()).toEqual(
      [name, `${name}.sha256`].sort(),
    );
    expect(fs.existsSync(path.join(outDir, '.dcs-backup.lock'))).toBe(false);
    expectSidecar(archive);

    const required =
      './ ./.session-secret ./.totp-key ./.initial-admin.txt ./.instance.lock ./users/u1/characters/c1.json ./parties/p1/party.json';
    const entries = tarList(archive);
    for (const expected of required.split(' ')) {
      expect(entries, expected).toContain(expected);
    }
    expect(entries.some((e) => /backups|dcs-backup-/.test(e))).toBe(false);

    const dir = extract(archive);
    const read = (rel: string) => fs.readFileSync(path.join(dir, rel), 'utf8');
    expect(read('.session-secret')).toBe(`${SECRET}-session\n`);
    expect(read('.totp-key')).toBe(`${SECRET}-totp\n`);
    expect(read('users/u1/characters/c1.json')).toBe('{"id":"c1"}\n');

    expect(r.stdout).toContain(`архив: ${archive}`);
    expect(r.stdout).toContain(`sha256: ${sha(archive)}  ${name}`);
    expect(r.stdout).toContain(`checksum: ${archive}.sha256`);
    expectTokens(r.stdout, 'размер:', 'секреты');
    expect(r.stdout).toContain(
      'пользователей: 2, листов: 2, столов: 1, храню: 7',
    );
    expect(r.stdout + r.stderr).not.toContain(SECRET);
    expect(snapshot(dataDir)).toEqual(before);
  });

  it('--dry-run печатает план и счётчики и ничего не пишет', () => {
    const { root, dataDir, outDir } = fixture();
    const before = snapshot(root);
    const r = run(cli(dataDir, outDir, '--dry-run', '--keep', '2'));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toBe('');
    expect(fs.existsSync(outDir)).toBe(false);
    expect(snapshot(root)).toEqual(before);
    expectTokens(r.stdout, 'DRY-RUN', 'архив:', 'lock:', 'размер:', 'секреты');
    expect(r.stdout).toContain('будет удалено старых архивов: 0');
    expect(r.stdout).toContain(
      'пользователей: 2, листов: 2, столов: 1, храню: 2',
    );
    const planned = r.stdout.match(/dcs-backup-[^/\s]+\.tar\.gz/)?.[0] ?? '';
    expect(planned).toMatch(RE);
  });

  it('работает с путями из пробелов и кириллицы', () => {
    const root = tempDir('dcs backup тест-');
    const dataDir = path.join(root, 'данные мастера', 'data');
    const outDir = path.join(root, 'резервные копии', 'dcs');
    seed(dataDir);
    put(dataDir, 'users/u1/characters/лист героя.json', '{"id":"c3"}\n');
    const r = run(cli(dataDir, outDir));
    expect(r.status, r.stderr).toBe(0);
    const [name] = archives(outDir);
    expect(name).toMatch(RE);
    const archive = path.join(outDir, name);
    // Листинг tar зависит от локали и может экранировать кириллицу; сам путь
    // проверяем распаковкой, а в листинге — независимый от локали ASCII-файл.
    expect(tarList(archive)).toContain('./users/u1/characters/c1.json');
    const dir = extract(archive);
    const sheet = path.join(dir, 'users/u1/characters/лист героя.json');
    expect(fs.readFileSync(sheet, 'utf8')).toBe('{"id":"c3"}\n');
    expectTokens(r.stdout, 'пользователей: 2, листов: 3, столов: 1', archive);
    expectSidecar(archive);
  });

  it('ротация оставляет последние keep и не трогает чужие файлы', () => {
    const { dataDir, outDir } = fixture();
    const now = Date.now();
    seedArchive(outDir, old('01'), now - 30_000);
    seedArchive(outDir, old('02'), now - 20_000);
    seedArchive(outDir, old('03'), now - 10_000);
    const foreign =
      'notes.txt custom-backup-2026.tar.gz dcs-backup-notes.txt'.split(' ');
    for (const name of foreign) put(outDir, name, `x ${name}`);

    const r = run(cli(dataDir, outDir, '--keep', '2'));
    expect(r.status, r.stderr).toBe(0);
    const left = archives(outDir);
    expect(left).toHaveLength(2);
    expect(left).toContain(old('03'));
    const fresh = left.find((item) => !item.startsWith('dcs-backup-2026-01-'));
    expect(fresh, 'новый архив').toBeDefined();
    for (const gone of [old('01'), old('02')]) {
      expect(fs.existsSync(path.join(outDir, gone)), gone).toBe(false);
      expect(fs.existsSync(path.join(outDir, `${gone}.sha256`))).toBe(false);
    }
    expect(fs.existsSync(path.join(outDir, `${old('03')}.sha256`))).toBe(true);
    for (const name of foreign) {
      expect(fs.existsSync(path.join(outDir, name)), name).toBe(true);
    }
    expectTokens(r.stdout, 'ротация: удалено старых архивов: 2', old('01'));
    expect(fs.existsSync(path.join(outDir, '.dcs-backup.lock'))).toBe(false);
    if (fresh) expectSidecar(path.join(outDir, fresh));
  });

  it('lock: параллельный запуск — ошибка «бэкап уже идёт», lock остаётся', () => {
    const { dataDir, outDir } = fixture();
    const lock = path.join(outDir, '.dcs-backup.lock');
    fs.mkdirSync(lock, { recursive: true });
    const r = run(cli(dataDir, outDir));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('бэкап уже идёт');
    expect(archives(outDir)).toEqual([]);
    expect(fs.readdirSync(lock)).toEqual([]);
  });

  it('дефолты ./data и ./backups; DCS_* и --keep важнее окружения', () => {
    const root = tempDir();
    seed(path.join(root, 'data'));
    const def = run([], {}, root);
    expect(def.status, def.stderr).toBe(0);
    const [first] = archives(path.join(root, 'backups'));
    expect(first).toMatch(RE);
    if (!first) throw new Error('архив не создан');
    expectTokens(
      def.stdout,
      path.join(root, 'backups', first),
      'пользователей: 2, листов: 2, столов: 1, храню: 7',
    );

    const dataDir = path.join(root, 'data-env');
    seed(dataDir);
    const envOut = path.join(root, 'out-env');
    const oldFile = seedArchive(envOut, old('01'), Date.now() - 1000);
    const env: Env = {
      DCS_DATA_DIR: dataDir,
      DCS_BACKUP_DIR: envOut,
      DCS_BACKUP_KEEP: '1',
    };
    const viaEnv = run([], env, root);
    expect(viaEnv.status, viaEnv.stderr).toBe(0);
    expect(fs.existsSync(oldFile)).toBe(false);
    expect(archives(envOut)).toHaveLength(1);
    expect(viaEnv.stdout).toContain('храню: 1');

    // Явные --out/--keep сильнее окружения, даже невалидного.
    const cliOut = path.join(root, 'out-cli');
    const viaCli = run(cli(dataDir, cliOut, '--keep', '2'), {
      ...env,
      DCS_BACKUP_KEEP: '0',
    });
    expect(viaCli.status, viaCli.stderr).toBe(0);
    expect(archives(cliOut)).toHaveLength(1);
    expect(archives(envOut)).toHaveLength(1);
    expect(viaCli.stdout).toContain('храню: 2');
  });
});

describe.skipIf(process.platform === 'win32')('нет tar в PATH (POSIX)', () => {
  it('понятная ошибка, out не создаётся (пустой PATH)', () => {
    const { root, dataDir, outDir } = fixture();
    const emptyBin = tempDir('dcs-backup-empty-bin-');
    const before = snapshot(root);
    const r = run(cli(dataDir, outDir), { PATH: emptyBin });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Не найдено: tar');
    expect(fs.existsSync(outDir)).toBe(false);
    expect(snapshot(root)).toEqual(before);
  });
});
