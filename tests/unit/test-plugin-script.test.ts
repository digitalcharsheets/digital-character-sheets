import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

/**
 * `scripts/tests/test-plugin.mjs` должен падать внятно: без цели, на
 * несуществующем id и на пустом каталоге. Молчаливый exit 0 хуже ошибки —
 * так TEST-6 и прожил до 0.33.2. Успешный запуск проверяет DoD трекера
 * (`npm run test:plugin -- example`), здесь — только контракт ошибок.
 */
const SCRIPT = path.resolve('scripts/tests/test-plugin.mjs');
const temps: string[] = [];

function run(args: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    timeout: 20_000,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

afterAll(() => {
  for (const dir of temps.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('test:plugin: контракт ошибок', () => {
  it('без цели печатает справку и выходит с 1', () => {
    const result = run([]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('npm run test:plugin -- <id|путь>');
  });

  it('неизвестный id перечисляет кандидатов', () => {
    const result = run(['no-such-plugin']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('не найден каталог тестов');
    expect(result.stderr).toContain('src/games/no-such-plugin/tests');
    expect(result.stderr).toContain('tests/fixtures/no-such-plugin/tests');
  });

  it('пустой каталог с тестами — ошибка, а не зелёный прогон', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-plugin-tests-'));
    temps.push(dir);
    const result = run([dir]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('нет ни одного *.test.ts');
  });

  it('эталонная фикстура находит собственные тесты', () => {
    const result = run(['example']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('plugin.test.ts');
  });
});
