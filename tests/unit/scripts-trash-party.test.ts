import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: PARTY TRASH CLI ────────────────────────────────────────────
 * `restore-party` — операторский вход в `.trash/parties`, а не пользовательский
 * API. Проверяем его запуском процесса: безопасный `p_…` из meta, запрет
 * перезаписи живого стола и отказ на небезопасный id должны быть видны
 * оператору, а не молча «восстановить не туда».
 *
 * Дублирует часть `parties-trash` намеренно: там проверен формат meta и
 * перенос каталога функций, здесь — поведение точки входа и коды возврата.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SCRIPT = path.join(ROOT, 'scripts', 'trash.mjs');
const PARTY_ID = 'p_01ARZ3NDEK';

let dataDir: string;

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function run(args: readonly string[]): RunResult {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, DCS_DATA_DIR: dataDir },
    timeout: 30_000,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2));
}

/** Теневая копия стола в `.trash/parties/<partyId>-<stamp>`. */
function seedTrash(
  partyId: string,
  metaPartyId: string = partyId,
  dirName: string = `${partyId}-2026-05-12T18-00-00`,
): string {
  const dir = path.join(dataDir, '.trash', 'parties', dirName);
  writeJson(path.join(dir, 'party.json'), { id: partyId, name: 'Стол' });
  writeJson(path.join(dir, 'meta.json'), {
    version: 1,
    kind: 'party',
    partyId: metaPartyId,
    name: 'Стол',
    ownerUid: '11111111-2222-4333-8444-555555555555',
    deletedAt: '2026-05-12T18:00:00.000Z',
    expiresAt: '2026-05-26T18:00:00.000Z',
    reason: 'delete',
  });
  return dir;
}

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-trash-party-'));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('scripts/trash.mjs restore-party', () => {
  it('возвращает стол в parties/<id> и убирает meta.json', () => {
    const trashDir = seedTrash(PARTY_ID);
    const result = run(['restore-party', PARTY_ID]);
    expect(result.status).toBe(0);

    const restored = path.join(dataDir, 'parties', PARTY_ID);
    expect(fs.existsSync(path.join(restored, 'party.json'))).toBe(true);
    expect(fs.existsSync(path.join(restored, 'meta.json'))).toBe(false);
    expect(fs.existsSync(trashDir)).toBe(false);
    expect(result.stdout).toContain(PARTY_ID);
  });

  it('не перезаписывает живой стол и оставляет копию в корзине', () => {
    const trashDir = seedTrash(PARTY_ID);
    const live = path.join(dataDir, 'parties', PARTY_ID);
    writeJson(path.join(live, 'party.json'), { id: PARTY_ID, name: 'Живой' });

    const result = run(['restore-party', PARTY_ID]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('уже существует');
    expect(fs.readFileSync(path.join(live, 'party.json'), 'utf8')).toContain(
      'Живой',
    );
    expect(fs.existsSync(trashDir)).toBe(true);
  });

  it('игнорирует небезопасный partyId из meta и берёт id из имени каталога', () => {
    const trashDir = seedTrash(PARTY_ID, '../users/victim');
    const result = run(['restore-party', PARTY_ID]);
    expect(result.status).toBe(0);
    expect(fs.existsSync(path.join(dataDir, 'users'))).toBe(false);
    expect(
      fs.existsSync(path.join(dataDir, 'parties', PARTY_ID, 'party.json')),
    ).toBe(true);
    expect(fs.existsSync(trashDir)).toBe(false);
  });

  it('отказывается, если ни meta, ни имя каталога не дают безопасного id', () => {
    const dirName = 'not-a-party-2026-05-12T18-00-00';
    const trashDir = seedTrash(PARTY_ID, '../users/victim', dirName);
    const result = run(['restore-party', dirName]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('безопасного partyId');
    expect(fs.existsSync(trashDir)).toBe(true);
    expect(fs.existsSync(path.join(dataDir, 'users'))).toBe(false);
  });

  it('сообщает о ненайденной копии и не создаёт каталогов', () => {
    const result = run(['restore-party', PARTY_ID]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('копия не найдена');
    expect(fs.existsSync(path.join(dataDir, 'parties'))).toBe(false);
  });

  it('list-parties показывает копию без раскрытия пути', () => {
    seedTrash(PARTY_ID);
    const result = run(['list-parties']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(PARTY_ID);
    expect(result.stdout).toContain('Стол');
    expect(result.stdout).not.toContain(dataDir);
  });
});
