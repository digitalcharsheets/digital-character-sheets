import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  readDestructionActs,
  readDestructionJournal,
  testOperatorConfig,
  type DestructionActRecord,
} from '@tests/support/destruction-fixtures';

/**
 * ─── LANDMARK: TRASH PURGE ACTS ────────────────────────────────────────────
 * `scripts/trash.mjs purge` — операторская очистка корзины аккаунтов. По
 * приказу Роскомнадзора № 179 она обязана оставлять акт об уничтожении и
 * выгрузку из журнала; проверяем запись, причины (`retention_expired` против
 * `operator_purge`), запрет без `--yes` и команды `acts`/`journal`.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SCRIPT = path.join(ROOT, 'scripts', 'trash.mjs');

const UID_EXPIRED = '11111111-2222-4333-8444-555555555555';
const UID_FRESH = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const CONFIG = testOperatorConfig({
  publicName: 'DC Sheets CLI',
  name: 'Пётр Операторов',
  postalAddress: 'г. Тест, ул. Админская, 2',
  contactEmail: 'operator@example.org',
  registryNumber: 'REG-42',
});

let dataDir: string;

function run(args: readonly string[]) {
  const env = {
    ...process.env,
    DCS_DATA_DIR: dataDir,
    DCS_CONFIG_PATH: path.join(dataDir, 'no-config.json'),
    DCS_CONFIG: JSON.stringify(CONFIG),
  };
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [SCRIPT, ...args],
    { cwd: ROOT, encoding: 'utf8', env, timeout: 30_000 },
  );
  return { status, stdout: stdout ?? '', stderr: stderr ?? '' };
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

function seedAccount(
  uid: string,
  options: { expired: boolean; login?: string; displayName?: string },
): string {
  const dir = path.join(
    dataDir,
    '.trash',
    'users',
    `${uid}-2026-12-01T00-00-00`,
  );
  writeJson(path.join(dir, 'meta.json'), {
    version: 1,
    kind: 'account',
    uid,
    deletedAt: '2026-12-01T00:00:00.000Z',
    expiresAt: options.expired
      ? '2026-12-02T00:00:00.000Z'
      : '2099-01-01T00:00:00.000Z',
  });
  writeJson(path.join(dir, 'user.json'), {
    uid,
    username: options.login ?? 'secret-login',
    displayName: options.displayName ?? 'Секретное Имя',
  });
  return dir;
}

function actsDir(): string {
  return path.join(dataDir, 'destruction', 'acts');
}

function readActs(): DestructionActRecord[] {
  return readDestructionActs(dataDir);
}

function readJournal() {
  return readDestructionJournal(dataDir);
}

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-trash-act-'));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('scripts/trash.mjs purge: акт и журнал', () => {
  it('удаляет просроченный аккаунт и пишет акт с реквизитами оператора', () => {
    const expiredDir = seedAccount(UID_EXPIRED, { expired: true });
    const freshDir = seedAccount(UID_FRESH, { expired: false });

    const result = run(['purge', '--yes']);
    expect(result.status).toBe(0);
    expect(fs.existsSync(expiredDir)).toBe(false);
    expect(fs.existsSync(freshDir)).toBe(true);
    expect(result.stdout).toContain('Удалено:');

    const acts = readActs();
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({
      version: 1,
      operator: CONFIG.legal.operator,
      processor: null,
      informationSystem: 'DC Sheets CLI',
      subject: { kind: 'account', uid: UID_EXPIRED, objectId: null },
      reason: 'retention_expired',
      reasonText: 'истёк срок хранения в корзине (14 дней)',
      performedBy: 'operator',
      responsible: 'Пётр Операторов',
      signature: null,
    });
    expect(acts[0].id).toMatch(/^act_\d{8}T\d{9}Z_[0-9a-f]{8}$/);
    expect(acts[0].categories.length).toBeGreaterThan(0);
    expect(result.stdout).toContain(acts[0].id);

    const journal = readJournal();
    expect(journal).toHaveLength(1);
    expect(journal[0]).toMatchObject({
      event: 'destruction',
      actId: acts[0].id,
      destroyedAt: acts[0].destroyedAt,
      subject: acts[0].subject,
      informationSystem: 'DC Sheets CLI',
      reason: 'retention_expired',
    });

    // Лишних ПДн в акте и журнале нет: логин и имя из удалённого аккаунта
    // остаются только в удалённой тени, а не в подтверждающих документах.
    const serialized = JSON.stringify({ acts, journal });
    expect(serialized).not.toContain('secret-login');
    expect(serialized).not.toContain('Секретное Имя');
  });

  it('--all удаляет и свежие записи с причиной operator_purge; acts и journal выгружают', () => {
    seedAccount(UID_EXPIRED, { expired: true });
    seedAccount(UID_FRESH, { expired: false });

    expect(run(['purge', '--all', '--yes']).status).toBe(0);
    const acts = readActs();
    expect(acts).toHaveLength(2);
    const byUid = new Map(acts.map((act) => [act.subject.uid, act]));
    expect(byUid.get(UID_EXPIRED)?.reason).toBe('retention_expired');
    expect(byUid.get(UID_FRESH)?.reason).toBe('operator_purge');

    const list = run(['acts']);
    expect(list.status).toBe(0);
    expect(list.stdout).toContain(UID_EXPIRED);
    expect(list.stdout).toContain('operator_purge');

    const json = run(['acts', '--json']);
    expect(json.status).toBe(0);
    const parsed = JSON.parse(json.stdout) as DestructionActRecord[];
    expect(parsed.map((act) => act.id)).toEqual(acts.map((act) => act.id));

    const exportJournal = run(['journal']);
    expect(exportJournal.status).toBe(0);
    const lines = exportJournal.stdout
      .split('\n')
      .filter((line) => line.trim() !== '');
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => JSON.parse(line).actId)).toEqual(
      acts.map((act) => act.id),
    );
  });

  it('без --yes ничего не удаляет и акт не пишет', () => {
    const expiredDir = seedAccount(UID_EXPIRED, { expired: true });

    const result = run(['purge']);
    expect(result.status).toBe(2);
    expect(fs.existsSync(expiredDir)).toBe(true);
    expect(readActs()).toEqual([]);
    expect(readJournal()).toEqual([]);
    expect(result.stderr).toContain('--yes');
  });

  it('пустая корзина: актов нет, выгрузка пустая', () => {
    const result = run(['purge', '--yes']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Нечего очищать');
    expect(readActs()).toEqual([]);
    expect(readJournal()).toEqual([]);

    expect(run(['acts']).stdout).toContain('Актов об уничтожении нет');
    expect(JSON.parse(run(['acts', '--json']).stdout)).toEqual([]);
    expect(run(['journal']).stdout).toBe('');
  });
});
