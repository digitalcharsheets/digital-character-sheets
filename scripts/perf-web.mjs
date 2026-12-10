#!/usr/bin/env node
// ============================================================================
//  scripts/perf-web.mjs — @perf-проверки в браузере на одноразовом сервере
//
//  Поднимает `next start` с временным DCS_DATA_DIR (как predeploy/smoke),
//  запускает Playwright с playwright.perf.config.ts и гасит сервер. Пишет
//  артефакты в `.perf-results/<stamp>/`: JSON Playwright, сводку с цифрами,
//  лог прогона. `--assert` делает падение гейта явным (exit 1), но лог и
//  цифры остаются в любом случае.
//
//  Флаги:
//    --app-dir DIR   каталог собранного приложения (по умолчанию cwd)
//    --out-dir DIR   каталог артефактов (по умолчанию .perf-results/<stamp>)
//    --assert        exit 1 при падении (для CI/predeploy)
//    --grep PATTERN  проброс в Playwright
// ============================================================================
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { freePort, startPerfServer } from './lib/perf-http.mjs';

function parseArgs(argv) {
  const options = {
    appDir: process.cwd(),
    outDir: '',
    assert: false,
    playwrightArgs: [],
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--app-dir') {
      options.appDir = path.resolve(argv[++index]);
    } else if (arg === '--out-dir') {
      options.outDir = path.resolve(argv[++index]);
    } else if (arg === '--assert') {
      options.assert = true;
    } else {
      options.playwrightArgs.push(arg);
    }
  }
  return options;
}

function readBuildId(appDir) {
  try {
    return fs
      .readFileSync(path.join(appDir, '.next', 'BUILD_ID'), 'utf8')
      .trim();
  } catch {
    return null;
  }
}

const options = parseArgs(process.argv.slice(2));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir =
  options.outDir || path.join(options.appDir, '.perf-results', stamp);
fs.mkdirSync(outDir, { recursive: true });
const logPath = path.join(outDir, 'perf-web.log');
const jsonPath = path.join(outDir, 'perf-web.json');
const summaryPath = path.join(outDir, 'summary.json');
const logStream = fs.createWriteStream(logPath, { flags: 'a' });

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-perf-web-'));
const port = await freePort();
const server = await startPerfServer({
  appDir: options.appDir,
  dataDir,
  port,
  loopDelayFile: path.join(dataDir, 'loop.json'),
});

const playwright = path.join(
  options.appDir,
  'node_modules',
  '.bin',
  'playwright',
);
const child = spawn(
  playwright,
  [
    'test',
    '-c',
    'playwright.perf.config.ts',
    '--reporter=list,json',
    ...options.playwrightArgs,
  ],
  {
    cwd: options.appDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      DCS_PERF_BASE_URL: server.baseUrl,
      PLAYWRIGHT_JSON_OUTPUT_NAME: jsonPath,
      ...(fs.existsSync(path.join(options.appDir, '.playwright-browsers'))
        ? {
            PLAYWRIGHT_BROWSERS_PATH: path.join(
              options.appDir,
              '.playwright-browsers',
            ),
          }
        : {}),
    },
  },
);

child.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  logStream.write(chunk);
});
child.stderr.on('data', (chunk) => {
  process.stderr.write(chunk);
  logStream.write(chunk);
});

const exitCode = await new Promise((resolve) => {
  child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
});

await server.stop();
fs.rmSync(dataDir, { recursive: true, force: true });

const failures = [];
let passed = 0;
let total = 0;
try {
  const report = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  for (const suite of report.suites ?? []) {
    const stack = [suite];
    while (stack.length > 0) {
      const current = stack.pop();
      for (const spec of current.specs ?? []) {
        total += 1;
        // Playwright JSON: spec.ok true для expected/flaky, false для
        // unexpected; статусы тестов строковые и 'passed' там не бывает.
        const ok = spec.ok === true;
        if (ok) passed += 1;
        else {
          failures.push(`${current.title} › ${spec.title}`);
        }
      }
      stack.push(...(current.suites ?? []));
    }
  }
} catch {
  failures.push('perf-web.json не прочитан');
}

const summary = {
  stamp,
  appDir: options.appDir,
  buildId: readBuildId(options.appDir),
  baseUrl: server.baseUrl,
  exitCode,
  passed,
  total,
  failures,
  artifacts: { json: jsonPath, log: logPath },
};
fs.writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);

console.log(
  `[perf-web] ${passed}/${total} passed, exit ${exitCode}; артефакты: ${outDir}`,
);
if (failures.length > 0) {
  console.error(`[perf-web] падения:\n- ${failures.join('\n- ')}`);
  console.error(`[perf-web] лог: ${logPath}`);
}

if (exitCode !== 0 && !options.assert) {
  console.error(
    '[perf-web] прогон с падениями; добавьте --assert для CI-гейта',
  );
}
process.exitCode = exitCode;
