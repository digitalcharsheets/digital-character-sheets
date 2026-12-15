import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { pruneExpiredQuarantine } from '@/lib/character-quarantine';
import { getQuarantineDir, getQuarantineReportFile } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * Ретенция карантина: старые копии уходят, свежие и `report.jsonl` остаются.
 * Возраст берётся по mtime, поэтому тест выставляет его явно и не зависит от
 * скорости ФС.
 */

const RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-06-01T12:00:00.000Z');

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  removeDir(dataDir);
});

async function writeCopy(
  group: string,
  name: string,
  ageMs: number,
): Promise<string> {
  const dir = getQuarantineDir(group);
  await fsp.mkdir(dir, { recursive: true });
  const file = path.join(dir, name);
  await fsp.writeFile(file, '{"broken": true}', 'utf8');
  const when = new Date(NOW - ageMs);
  await fsp.utimes(file, when, when);
  return file;
}

describe('pruneExpiredQuarantine', () => {
  it('удаляет копии старше 90 дней и не трогает свежие и report.jsonl', async () => {
    await fsp.mkdir(getQuarantineDir(), { recursive: true });
    const report = getQuarantineReportFile();
    await fsp.writeFile(report, '{"reason":"broken"}\n', 'utf8');
    const oldReport = new Date(NOW - 365 * DAY_MS);
    await fsp.utimes(report, oldReport, oldReport);

    const oldCharacter = await writeCopy(
      'uid-1',
      'sheet-2026-01-01.json',
      (RETENTION_DAYS + 1) * DAY_MS,
    );
    const freshCharacter = await writeCopy(
      'uid-2',
      'sheet-2026-05-20.json',
      (RETENTION_DAYS - 10) * DAY_MS,
    );
    const oldParty = await writeCopy(
      'parties',
      'party-2026-01-01.json',
      (RETENTION_DAYS + 1) * DAY_MS,
    );
    const freshParty = await writeCopy(
      'parties',
      'party-2026-05-20.json',
      (RETENTION_DAYS - 10) * DAY_MS,
    );

    const outcome = await pruneExpiredQuarantine(NOW);

    expect(outcome).toEqual({ removed: 2, errors: [] });
    expect(fs.existsSync(oldCharacter)).toBe(false);
    expect(fs.existsSync(oldParty)).toBe(false);
    expect(fs.existsSync(freshCharacter)).toBe(true);
    expect(fs.existsSync(freshParty)).toBe(true);
    expect(fs.existsSync(report)).toBe(true);
    // Группа осталась только там, где есть свежая копия.
    expect(fs.existsSync(getQuarantineDir('uid-1'))).toBe(false);
    expect(fs.existsSync(getQuarantineDir('uid-2'))).toBe(true);
    expect(fs.existsSync(getQuarantineDir('parties'))).toBe(true);
  });

  it('на отсутствующем каталоге карантина ничего не делает', async () => {
    const outcome = await pruneExpiredQuarantine(NOW);

    expect(outcome).toEqual({ removed: 0, errors: [] });
  });
});
