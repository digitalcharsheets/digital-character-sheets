import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { listPluginManifests } from '@/games/plugin-manifests';
import {
  assertDataBaseline,
  DataBaselineError,
} from '@/lib/data-baseline/preflight';
import { getDataBaselineVersions } from '@/lib/data-baseline/versions';
import { runStartupMaintenance } from '@/lib/startup';

import {
  captureStartupOutput,
  removeDir,
  useTempDataDir,
} from '@tests/support';
import { preflightReport as preflight } from '@tests/support/data-baseline';
import {
  snapshotDataDir,
  TEST_PARTY_ID,
  TEST_SCENE_ID,
  TEST_UID,
  writeDataFile,
} from '@tests/support/preflight-fixtures';

let dataDir = '';
let write: (relativePath: string, content: unknown) => string;

const manifests = listPluginManifests();
const baseline = getDataBaselineVersions();

beforeEach(() => {
  dataDir = useTempDataDir();
  write = (relativePath, content) =>
    writeDataFile(dataDir, relativePath, content);
});

afterEach(() => {
  delete process.env.DCS_DATA_DIR;
  delete process.env.NEXT_RUNTIME;
  removeDir(dataDir);
});

function seedOldData(): void {
  write(`users/${TEST_UID}/user.json`, {
    schemaVersion: baseline.profile - 1,
    uid: TEST_UID,
    username: 'hero',
    displayName: 'Hero',
    passwordHash: 'secret-password-hash-value',
  });
  write(`users/${TEST_UID}/characters/old.json`, {
    systemId: manifests[0].id,
    schemaVersion: manifests[0].schemaVersion - 1,
  });
  write(`parties/${TEST_PARTY_ID}/party.json`, {
    v: baseline.party - 1,
    id: TEST_PARTY_ID,
  });
  write(`parties/${TEST_PARTY_ID}/scenes/${TEST_SCENE_ID}.json`, {
    v: baseline.scene - 1,
    id: TEST_SCENE_ID,
  });
  write('.session-secret', 'secret-session-value');
}

describe('preflight: обход archive/trash и .trash-теней', () => {
  it('проверяет archive, trash и теневые копии аккаунтов и столов', async () => {
    const first = manifests[0];
    const oldSheet = {
      systemId: first.id,
      schemaVersion: first.schemaVersion - 1,
    };
    write(`users/${TEST_UID}/archive/old.json`, oldSheet);
    write(`users/${TEST_UID}/trash/old.json`, oldSheet);
    write(`.trash/users/${TEST_UID}-20260101/user.json`, {
      schemaVersion: baseline.profile - 1,
    });
    write(`.trash/users/${TEST_UID}-20260101/characters/old.json`, oldSheet);
    write(`.trash/users/${TEST_UID}-20260101/archive/old.json`, oldSheet);
    write(`.trash/users/${TEST_UID}-20260101/trash/old.json`, oldSheet);
    write(`.trash/users/${TEST_UID}-20260101/meta.json`, { schemaVersion: 1 });
    write(`.trash/parties/${TEST_PARTY_ID}-20260101/party.json`, {
      v: baseline.party - 1,
    });
    write(
      `.trash/parties/${TEST_PARTY_ID}-20260101/scenes/${TEST_SCENE_ID}.json`,
      { v: baseline.scene - 1 },
    );
    write(`.trash/parties/${TEST_PARTY_ID}-20260101/meta.json`, { v: 1 });

    const report = await preflight();
    expect(report.ok).toBe(false);
    const expectedPaths = [
      `users/${TEST_UID}/archive/old.json`,
      `users/${TEST_UID}/trash/old.json`,
      `.trash/users/${TEST_UID}-20260101/user.json`,
      `.trash/users/${TEST_UID}-20260101/characters/old.json`,
      `.trash/users/${TEST_UID}-20260101/archive/old.json`,
      `.trash/users/${TEST_UID}-20260101/trash/old.json`,
      `.trash/parties/${TEST_PARTY_ID}-20260101/party.json`,
      `.trash/parties/${TEST_PARTY_ID}-20260101/scenes/${TEST_SCENE_ID}.json`,
    ].sort((a, b) => a.localeCompare(b, 'en'));
    expect(report.violations.map((violation) => violation.path)).toEqual(
      expectedPaths,
    );
    const byPath = new Map(
      report.violations.map((violation) => [violation.path, violation]),
    );
    expect(
      byPath.get(`.trash/users/${TEST_UID}-20260101/user.json`),
    ).toMatchObject({
      kind: 'profile',
      reason: 'older',
      version: baseline.profile - 1,
    });
    expect(
      byPath.get(`.trash/users/${TEST_UID}-20260101/characters/old.json`),
    ).toMatchObject({ kind: 'character', reason: 'older' });
    expect(
      byPath.get(`.trash/parties/${TEST_PARTY_ID}-20260101/party.json`),
    ).toMatchObject({ kind: 'party', reason: 'older' });
    expect(
      byPath.get(
        `.trash/parties/${TEST_PARTY_ID}-20260101/scenes/${TEST_SCENE_ID}.json`,
      ),
    ).toMatchObject({ kind: 'scene', reason: 'older' });
    expect(
      report.violations.some((violation) =>
        violation.path.endsWith('/meta.json'),
      ),
    ).toBe(false);
    expect(report.checked).toEqual({
      profiles: 1,
      characters: 5,
      scenes: 1,
      parties: 1,
    });
  });
});

describe('preflight в старте', () => {
  it('runStartupMaintenance отказывает до maintenance, не меняя файлы и карантин', async () => {
    seedOldData();
    const before = snapshotDataDir(dataDir);
    const errors: Array<Record<string, unknown>> = [];
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation((...args: unknown[]) => {
        for (const arg of args) {
          errors.push(JSON.parse(String(arg)) as Record<string, unknown>);
        }
      });

    let caught: unknown;
    try {
      await runStartupMaintenance({ force: true });
    } catch (error) {
      caught = error;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(DataBaselineError);
    const error = caught as DataBaselineError;
    const message = error.message;
    expect(message).toContain(`users/${TEST_UID}/user.json`);
    expect(message).toContain(`лист (${manifests[0].id})`);
    expect(message).toContain(`parties/${TEST_PARTY_ID}/party.json`);
    expect(message).toContain(
      `parties/${TEST_PARTY_ID}/scenes/${TEST_SCENE_ID}.json`,
    );
    expect(message).toContain(`версия ${baseline.profile - 1}`);
    expect(message).toContain(`требуется ${baseline.profile}`);
    expect(message).toContain('npm run data:upgrade -- --dry-run');
    expect(message).toContain('npm run data:upgrade -- --apply');
    // В архиве нет ни npm run, ни scripts/: preflight обязан назвать обе формы.
    expect(message).toContain(
      'node ops/data-upgrade.mjs --data-dir <data-dir> --dry-run',
    );
    expect(message).toContain(
      'node ops/data-upgrade.mjs --data-dir <data-dir> --apply',
    );
    expect(message).toContain('в архиве:');
    expect(message).not.toContain('secret-password-hash-value');
    expect(message).not.toContain('secret-session-value');

    // В журнал уходит одно структурированное событие, а не плоский текст;
    // полный текст с путями и командами остаётся в error.message.
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      severity: 'error',
      event: 'startup.preflight.blocked',
      dataDir,
      error: { name: 'DataBaselineError' },
    });
    const loggedMessage = (errors[0].error as { message: string }).message;
    expect(loggedMessage).toContain('npm run data:upgrade -- --dry-run');

    // Лок взят до preflight и снят после отказа: maintenance (индексы,
    // карантин, .bak) не начат, а data-dir остался ровно таким же.
    expect(fs.existsSync(path.join(dataDir, '.instance.lock'))).toBe(false);
    const after = snapshotDataDir(dataDir);
    expect(after).toEqual(before);
    expect(fs.existsSync(path.join(dataDir, '.quarantine'))).toBe(false);
    expect(fs.existsSync(path.join(dataDir, 'index'))).toBe(false);
    expect(
      fs.existsSync(
        path.join(dataDir, `parties/${TEST_PARTY_ID}/party.json.bak`),
      ),
    ).toBe(false);
    expect(
      fs.existsSync(
        path.join(
          dataDir,
          `parties/${TEST_PARTY_ID}/scenes/${TEST_SCENE_ID}.json.bak`,
        ),
      ),
    ).toBe(false);
  });

  it('старая сцена v1 останавливает старт до чтений и карантина', async () => {
    write(`users/${TEST_UID}/user.json`, {
      schemaVersion: baseline.profile,
      uid: TEST_UID,
      username: 'hero',
      displayName: 'Hero',
      passwordHash: 'hash-value',
    });
    write(`parties/${TEST_PARTY_ID}/party.json`, {
      v: baseline.party,
      id: TEST_PARTY_ID,
    });
    write(`parties/${TEST_PARTY_ID}/scenes/${TEST_SCENE_ID}.json`, {
      v: 1,
      id: TEST_SCENE_ID,
    });
    const before = snapshotDataDir(dataDir);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    let caught: unknown;
    try {
      await runStartupMaintenance({ force: true });
    } catch (error) {
      caught = error;
    } finally {
      errorSpy.mockRestore();
    }

    expect(caught).toBeInstanceOf(DataBaselineError);
    const message = (caught as Error).message;
    expect(message).toContain(
      `parties/${TEST_PARTY_ID}/scenes/${TEST_SCENE_ID}.json`,
    );
    expect(message).toContain('версия 1');
    expect(message).toContain('только офлайн-скрипт');
    // Ни сцена, ни профиль/стол не тронуты: maintenance (в т.ч. карантин
    // старых столов и пересборка индексов) не запускался.
    expect(snapshotDataDir(dataDir)).toEqual(before);
    expect(fs.existsSync(path.join(dataDir, '.quarantine'))).toBe(false);
    expect(fs.existsSync(path.join(dataDir, 'index'))).toBe(false);
  });

  it('чистый data-dir проходит preflight и обычный старт', async () => {
    const output = captureStartupOutput();
    const report = await runStartupMaintenance({ force: true });
    expect(report.dataDir).toBe(dataDir);
    expect(report.errors).toEqual([]);
    expect(report.profiles).toMatchObject({ total: 0, updated: 0 });
    expect(report.admin?.created).toBe(true);
    expect(fs.existsSync(path.join(dataDir, 'users'))).toBe(true);

    // Отчёты старта — структурированные события; пароль остаётся только в
    // человекочитаемом баннере и не попадает в JSON.
    expect(output.events.map((entry) => entry.event)).toEqual(
      expect.arrayContaining([
        'startup.profiles.checked',
        'startup.characters.checked',
        'startup.admin.created',
      ]),
    );
    expect(JSON.stringify(output.events)).not.toContain(
      report.admin!.password!,
    );
    expect(output.human).toContain('Создан служебный администратор');
  });

  it('register() завершает процесс, если preflight не прошёл', async () => {
    seedOldData();
    process.env.NEXT_RUNTIME = 'nodejs';
    const exitError = new Error('process.exit called');
    const exitCodes: Array<number | string | null | undefined> = [];
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(((
      code?: number | string | null,
    ): never => {
      exitCodes.push(code);
      throw exitError;
    }) as never);
    const output = captureStartupOutput();

    try {
      const { register } = await import('@/instrumentation');
      await expect(register()).rejects.toBe(exitError);
      expect(exitCodes).toEqual([1]);
      const preflight = output.events.find(
        (entry) => entry.event === 'startup.preflight.blocked',
      );
      expect(preflight).toMatchObject({
        severity: 'error',
        error: { name: 'DataBaselineError' },
      });
      const message = (preflight?.error as { message?: string })?.message ?? '';
      expect(message).toContain('npm run data:upgrade -- --dry-run');
      expect(message).toContain(`users/${TEST_UID}/user.json`);
    } finally {
      exitSpy.mockRestore();
    }
  });
});

describe('preflight: сообщение и отсутствие побочных записей', () => {
  it('сообщение содержит пути, версии, команду data:upgrade и не раскрывает секреты', async () => {
    const secret = 'secret-password-hash-value';
    write(`users/${TEST_UID}/user.json`, {
      schemaVersion: baseline.profile - 1,
      passwordHash: secret,
    });
    write(`users/${TEST_UID}/characters/old.json`, {
      systemId: manifests[0].id,
      schemaVersion: manifests[0].schemaVersion - 1,
      name: secret,
    });
    write(`users/${TEST_UID}/characters/str.json`, {
      systemId: manifests[0].id,
      schemaVersion: secret,
    });
    write(`parties/${TEST_PARTY_ID}/scenes/${TEST_SCENE_ID}.json`, { v: 1 });
    write('.session-secret', secret);

    let caught: unknown;
    try {
      await assertDataBaseline();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DataBaselineError);
    const error = caught as DataBaselineError;
    const message = error.message;

    expect(message).toContain(`users/${TEST_UID}/user.json`);
    expect(message).toContain(`версия ${baseline.profile - 1}`);
    expect(message).toContain(`требуется ${baseline.profile}`);
    expect(message).toContain(`users/${TEST_UID}/characters/old.json`);
    expect(message).toContain(`users/${TEST_UID}/characters/str.json`);
    expect(message).toContain('нечисловая');
    expect(message).toContain(`лист (${manifests[0].id})`);
    expect(message).toContain(
      `parties/${TEST_PARTY_ID}/scenes/${TEST_SCENE_ID}.json`,
    );
    expect(message).toContain('сцена');
    expect(message).toContain('только офлайн-скрипт');
    expect(message).toContain('npm run data:upgrade -- --dry-run');
    expect(message).toContain('npm run data:upgrade -- --apply');
    expect(message).not.toContain(secret);
    expect(message).toBe(new DataBaselineError(error.report).message);
    expect(error.report.ok).toBe(false);
    expect(error.name).toBe('DataBaselineError');
  });

  it('не создаёт, не меняет и не карантинит файлы', async () => {
    write(`users/${TEST_UID}/user.json`, {
      schemaVersion: baseline.profile - 1,
    });
    write(`users/${TEST_UID}/characters/old.json`, {
      systemId: manifests[0].id,
      schemaVersion: manifests[0].schemaVersion - 1,
    });
    write(`users/${TEST_UID}/characters/broken.json`, '{');
    write(`parties/${TEST_PARTY_ID}/party.json`, { v: 1 });
    write(`parties/${TEST_PARTY_ID}/scenes/${TEST_SCENE_ID}.json`, { v: 1 });

    const before = snapshotDataDir(dataDir);
    const report = await preflight();
    expect(report.ok).toBe(false);
    expect(report.violations.length).toBeGreaterThan(0);
    expect(snapshotDataDir(dataDir)).toEqual(before);

    expect(fs.existsSync(path.join(dataDir, '.quarantine'))).toBe(false);
    expect(fs.existsSync(path.join(dataDir, 'index'))).toBe(false);
    expect(fs.existsSync(path.join(dataDir, '.instance.lock'))).toBe(false);
  });
});
