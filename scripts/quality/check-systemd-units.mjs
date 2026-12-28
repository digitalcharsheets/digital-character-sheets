#!/usr/bin/env node
/**
 * Проверка systemd unit-файлов через systemd-analyze verify.
 *
 * Сам ExecStart здесь не исполняется и не обязан существовать: в копии
 * файла он заменяется на /bin/true. Проверяются синтаксис unit-файла,
 * секции, ключи, ссылки таймера на сервис и очевидные ошибки зависимостей.
 * Нет systemd-analyze — шаг явно пропускается.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { basename, join, resolve } from 'node:path';

import { collectFiles, ROOT } from './lib/files.mjs';

const binary = 'systemd-analyze';
const probe = spawnSync(binary, ['--version'], { stdio: 'ignore' });
if (probe.error) {
  console.warn('! systemd-analyze не найден — проверка unit-файлов пропущена');
  process.exit(0);
}

function collect() {
  return collectFiles(ROOT, ['.service', '.timer']);
}

const files = collect();

if (files.length === 0) {
  console.log('check-systemd-units: unit-файлов нет');
  process.exit(0);
}

const tmp = mkdtempSync(join(os.tmpdir(), 'dcs-systemd-'));
try {
  const copies = [];
  for (const file of files) {
    const source = readFileSync(resolve(ROOT, file), 'utf8');
    const safe = source.replace(/^ExecStart=.*$/gm, 'ExecStart=/bin/true');
    const target = join(tmp, basename(file));
    writeFileSync(target, safe, 'utf8');
    copies.push(target);
  }
  const result = spawnSync(binary, ['verify', '--man=no', ...copies], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (result.error || result.status !== 0) {
    console.error(
      `check-systemd-units: ${result.error?.message ?? result.stderr ?? result.stdout}`.trim(),
    );
    process.exit(1);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`check-systemd-units: проверено файлов: ${files.length}`);
