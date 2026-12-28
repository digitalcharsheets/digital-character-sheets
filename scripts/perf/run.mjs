#!/usr/bin/env node
// ============================================================================
//  scripts/perf/run.mjs — единый прогон перф-проверок
//
//  Подкоманды: web | load | bench | all | report. Оркестратор не переписывает
//  измерители: он вызывает `scripts/perf-web.mjs`, `scripts/load.mjs` и
//  `vitest bench`, складывает артефакты в `.perf-results/<stamp>/` (env.json,
//  web.json, load.json, bench.json, summary.md, failures/) и возвращает
//  единый exit code: 0 — все гейты прошли, 1 — любой упавший/дрейфующий шаг.
//
//  Флаги:
//    --app-dir DIR      каталог собранного приложения (по умолчанию cwd)
//    --out-dir DIR      каталог артефактов (по умолчанию .perf-results/<stamp>)
//    --compare DIR      сравнить с артефактами прошлого прогона (Δ к baseline)
//    --runs N           число прогонов нагрузки (по умолчанию 1; ночью — 3)
//    --scenarios LIST   сценарии нагрузки через запятую (проброс в load.mjs)
//    --big-share        профиль share-page на большом листе (проброс в load)
//    --duration SEC     длительность сценария нагрузки (по умолчанию 10)
//    --warmup SEC       прогрев нагрузки (по умолчанию 3)
//    --assert           совместимость с CI; прогон всегда возвращает exit 1
//                       при падении/дрейфе
//    --trend            для report: таблица последних прогонов
// ============================================================================
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadThresholds, readBudgets } from '../lib/perf-budgets.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);
const COMMANDS = new Set(['web', 'load', 'bench', 'all', 'report']);

function valueAfter(argv, flag, index) {
  const value = argv[index + 1];
  if (value === undefined) throw new Error(`Флаг ${flag} требует значение.`);
  return value;
}

function parseArgs(argv) {
  const options = {
    command: 'report',
    appDir: process.cwd(),
    outDir: '',
    compare: '',
    runs: 1,
    scenarios: '',
    bigShare: false,
    duration: 10,
    warmup: 3,
    assert: false,
    trend: false,
  };
  const positional = [];
  let index = 0;
  while (index < argv.length) {
    const arg = argv[index];
    switch (arg) {
      case '--app-dir':
        options.appDir = path.resolve(valueAfter(argv, arg, index));
        index += 2;
        break;
      case '--out-dir':
        options.outDir = path.resolve(valueAfter(argv, arg, index));
        index += 2;
        break;
      case '--compare':
        options.compare = path.resolve(valueAfter(argv, arg, index));
        index += 2;
        break;
      case '--runs':
        options.runs = Number(valueAfter(argv, arg, index));
        index += 2;
        break;
      case '--scenarios':
        options.scenarios = valueAfter(argv, arg, index);
        index += 2;
        break;
      case '--warmup':
        options.warmup = Number(valueAfter(argv, arg, index));
        index += 2;
        break;
      case '--duration':
        options.duration = Number(valueAfter(argv, arg, index));
        index += 2;
        break;
      case '--big-share':
        options.bigShare = true;
        index += 1;
        break;
      case '--assert':
        options.assert = true;
        index += 1;
        break;
      case '--trend':
        options.trend = true;
        index += 1;
        break;
      case '-h':
      case '--help':
        console.log(
          'Использование: node scripts/perf/run.mjs [web|load|bench|all|report] [--app-dir DIR] [--out-dir DIR] [--compare DIR] [--runs N] [--scenarios LIST] [--big-share] [--duration SEC] [--warmup SEC] [--assert] [--trend]',
        );
        process.exit(0);
        break;
      default:
        if (arg.startsWith('-')) throw new Error(`Неизвестный флаг: ${arg}`);
        positional.push(arg);
        index += 1;
    }
  }
  if (positional.length > 0) {
    const [first, ...rest] = positional;
    if (COMMANDS.has(first)) {
      options.command = first;
      if (options.command === 'report' && rest[0] && !options.outDir) {
        options.outDir = path.resolve(rest[0]);
      }
    } else if (options.command === 'report' && !options.outDir) {
      options.outDir = path.resolve(first);
    } else {
      throw new Error(`Неизвестная команда: ${first}`);
    }
  }
  if (!Number.isInteger(options.runs) || options.runs < 1) {
    throw new Error('--runs должен быть целым >= 1.');
  }
  if (!Number.isInteger(options.warmup) || options.warmup < 0) {
    throw new Error('--warmup должен быть целым >= 0.');
  }
  if (!Number.isInteger(options.duration) || options.duration < 1) {
    throw new Error('--duration должен быть целым >= 1.');
  }
  return options;
}

function gitValue(appDir, args) {
  const result = spawnSync('git', ['-C', appDir, ...args], {
    encoding: 'utf8',
  });
  return result.status === 0 ? result.stdout.trim() : null;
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

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function stampOf(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-');
}

function median(values) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function writeEnv(runDir, options) {
  const env = {
    stamp: path.basename(runDir),
    createdAt: new Date().toISOString(),
    appDir: options.appDir,
    commit: gitValue(options.appDir, ['rev-parse', 'HEAD']),
    branch: gitValue(options.appDir, ['rev-parse', '--abbrev-ref', 'HEAD']),
    dirty: (gitValue(options.appDir, ['status', '--porcelain']) ?? '') !== '',
    buildId: readBuildId(options.appDir),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    release: os.release(),
    hostname: os.hostname(),
    cpu: os.cpus()[0]?.model ?? 'unknown',
    cpuCount: os.cpus().length,
    totalMemBytes: os.totalmem(),
  };
  fs.writeFileSync(
    path.join(runDir, 'env.json'),
    `${JSON.stringify(env, null, 2)}\n`,
  );
  return env;
}

function runStep(step, command, args, { cwd, runDir, timeoutMs = 0 }) {
  const started = Date.now();
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs > 0 ? timeoutMs : undefined,
    maxBuffer: 64 * 1024 * 1024,
  });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  const exitCode = result.error ? 1 : (result.status ?? 1);
  const log = `$ ${[command, ...args].join(' ')}\n\n${stdout}${stderr}`;
  if (exitCode !== 0) {
    fs.mkdirSync(path.join(runDir, 'failures'), { recursive: true });
    fs.writeFileSync(path.join(runDir, 'failures', `${step}.log`), log);
  }
  return { step, exitCode, durationMs: Date.now() - started, log };
}

function collectWebAnnotations(json) {
  const items = [];
  const visit = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        for (const annotation of test.annotations ?? []) {
          items.push({
            test: spec.title,
            type: annotation.type,
            description: annotation.description,
          });
        }
      }
    }
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const suite of json.suites ?? []) visit(suite);
  return items;
}

function runWeb(options, runDir) {
  const step = runStep(
    'web',
    process.execPath,
    [
      path.join(ROOT, 'scripts', 'perf-web.mjs'),
      '--app-dir',
      options.appDir,
      '--out-dir',
      runDir,
      '--assert',
    ],
    { cwd: options.appDir, runDir, timeoutMs: 15 * 60 * 1000 },
  );
  const summary = readJson(path.join(runDir, 'summary.json'));
  const playwright = readJson(path.join(runDir, 'perf-web.json'), {});
  const annotations = collectWebAnnotations(playwright);
  const web = {
    step: 'web',
    exitCode: step.exitCode,
    durationMs: step.durationMs,
    summary,
    annotations,
    artifacts: {
      playwright: 'perf-web.json',
      summary: 'summary.json',
      log: 'perf-web.log',
    },
  };
  fs.writeFileSync(
    path.join(runDir, 'web.json'),
    `${JSON.stringify(web, null, 2)}\n`,
  );
  return web;
}

function loadArgs(options, outDir, assertSingle) {
  const args = [
    path.join(ROOT, 'scripts', 'load.mjs'),
    '--app-dir',
    options.appDir,
    '--out',
    outDir,
    '--duration',
    String(options.duration),
    '--warmup',
    String(options.warmup),
  ];
  // Один прогон гейтится собственным --assert; серия гейтится медианой
  // ниже, поэтому отдельные шумные прогоны не должны ронять шаг.
  if (assertSingle) args.push('--assert');
  if (options.bigShare) args.push('--big-share');
  if (options.scenarios) args.push('--scenarios', options.scenarios);
  return args;
}

function normalizeLoadItem(item) {
  if (!item || typeof item !== 'object') return null;
  if (item.summary) {
    return {
      name: item.name,
      rps: item.summary.rps ?? null,
      p95: item.summary.latencyMs?.p95 ?? null,
      p99: item.summary.latencyMs?.p99 ?? null,
      loopP99: item.loopDelay?.p99Ms ?? null,
      errors: item.summary.errors ?? null,
      non2xx: item.summary.non2xx ?? null,
    };
  }
  return {
    name: item.name,
    rps: item.rps ?? null,
    p95: item.p95 ?? null,
    p99: item.p99 ?? null,
    loopP99: item.loopP99 ?? null,
    errors: item.errors ?? null,
    non2xx: item.non2xx ?? null,
  };
}

function readLoadResults(loadJson) {
  if (!loadJson) return [];
  if (Array.isArray(loadJson.results)) {
    return loadJson.results.map(normalizeLoadItem).filter(Boolean);
  }
  if (Array.isArray(loadJson.runs)) {
    return loadJson.runs
      .flatMap((run) => run.results ?? [])
      .map(normalizeLoadItem)
      .filter(Boolean);
  }
  if (Array.isArray(loadJson.medians)) {
    return loadJson.medians.map(normalizeLoadItem).filter(Boolean);
  }
  return [];
}

function runLoad(options, runDir) {
  const runs = [];
  const perRun = [];
  for (let index = 1; index <= options.runs; index += 1) {
    const outDir =
      options.runs === 1 ? runDir : path.join(runDir, `load-${index}`);
    fs.mkdirSync(outDir, { recursive: true });
    const step = runStep(
      `load-${index}`,
      process.execPath,
      loadArgs(options, outDir, options.runs === 1),
      { cwd: options.appDir, runDir, timeoutMs: 30 * 60 * 1000 },
    );
    const jsonPath = path.join(outDir, 'load.json');
    const json = readJson(jsonPath);
    const results = readLoadResults(json);
    runs.push({ index, exitCode: step.exitCode, outDir, json });
    perRun.push({ index, exitCode: step.exitCode, results });

    if (options.runs > 1) {
      // Для каждого прогона сохраняем компактную сводку рядом с ним.
      fs.writeFileSync(
        path.join(outDir, 'load.step.json'),
        `${JSON.stringify(
          {
            index,
            exitCode: step.exitCode,
            outDir: path.relative(runDir, outDir),
            results,
            failures: json?.meta?.gate?.failures ?? [],
          },
          null,
          2,
        )}\n`,
      );
    }
  }

  if (options.runs === 1) {
    const only = runs[0];
    const load = {
      step: 'load',
      exitCode: only.exitCode,
      runs: [
        {
          index: 1,
          exitCode: only.exitCode,
          results: perRun[0].results,
          failures: only.json?.meta?.gate?.failures ?? [],
        },
      ],
      artifacts: { json: 'load.json', md: 'load.md' },
    };
    fs.writeFileSync(
      path.join(runDir, 'load.json'),
      `${JSON.stringify(load, null, 2)}\n`,
    );
    return load;
  }

  // Несколько прогонов: медиана по сценариям.
  const byScenario = new Map();
  for (const run of perRun) {
    for (const item of run.results) {
      if (!byScenario.has(item.name)) byScenario.set(item.name, []);
      byScenario.get(item.name).push(item);
    }
  }
  const aggregated = [];
  const thresholdFailures = [];
  const thresholds = loadThresholds();
  for (const [name, items] of byScenario.entries()) {
    const med = {
      name,
      rps: median(items.map((item) => item.rps)),
      p95: median(items.map((item) => item.p95)),
      p99: median(items.map((item) => item.p99)),
      loopP99: median(items.map((item) => item.loopP99)),
      errors: median(items.map((item) => item.errors)),
      non2xx: median(items.map((item) => item.non2xx)),
      runs: items,
    };
    const limits = thresholds[name] ?? {};
    if (options.assert && !thresholds[name]) {
      thresholdFailures.push(
        `${name}: в perf/budgets.json нет калиброванного порога`,
      );
    }
    if (limits.rps !== undefined && med.rps !== null && med.rps < limits.rps) {
      thresholdFailures.push(`${name}: median rps ${med.rps} < ${limits.rps}`);
    }
    if (
      limits.p95Ms !== undefined &&
      med.p95 !== null &&
      med.p95 > limits.p95Ms
    ) {
      thresholdFailures.push(
        `${name}: median p95 ${med.p95} > ${limits.p95Ms}`,
      );
    }
    if (
      limits.p99Ms !== undefined &&
      med.p99 !== null &&
      med.p99 > limits.p99Ms
    ) {
      thresholdFailures.push(
        `${name}: median p99 ${med.p99} > ${limits.p99Ms}`,
      );
    }
    if (
      limits.loopP99Ms !== undefined &&
      med.loopP99 !== null &&
      med.loopP99 > limits.loopP99Ms
    ) {
      thresholdFailures.push(
        `${name}: median loop p99 ${med.loopP99} > ${limits.loopP99Ms}`,
      );
    }
    aggregated.push(med);
  }
  const runFailures = runs
    .filter((run) => run.exitCode !== 0)
    .map((run) => `прогон ${run.index} завершился с exit ${run.exitCode}`);
  const errorFailures = [];
  for (const run of perRun) {
    for (const item of run.results) {
      if ((item.errors ?? 0) > 0 || (item.non2xx ?? 0) > 0) {
        errorFailures.push(
          `прогон ${run.index}, ${item.name}: errors ${item.errors ?? 0}, non2xx ${item.non2xx ?? 0}`,
        );
      }
    }
  }
  const failures = [...runFailures, ...errorFailures, ...thresholdFailures];
  const exitCode = failures.length > 0 ? 1 : 0;
  const load = {
    step: 'load',
    exitCode,
    runs: perRun.map((run) => ({
      index: run.index,
      exitCode: run.exitCode,
      results: run.results,
    })),
    medians: aggregated,
    failures,
    artifacts: { runs: 'load-<i>/load.json', summary: 'load.step.json' },
  };
  fs.writeFileSync(
    path.join(runDir, 'load.json'),
    `${JSON.stringify(load, null, 2)}\n`,
  );
  return load;
}

function collectBench(rawJson, appDir) {
  const results = [];
  for (const fileResult of rawJson?.testResults ?? []) {
    const file = path
      .relative(appDir, fileResult.name ?? '')
      .replace(/\\/g, '/');
    for (const assertion of fileResult.assertionResults ?? []) {
      const testName = [
        ...(assertion.ancestorTitles ?? []),
        assertion.title ?? assertion.fullName ?? '',
      ]
        .filter(Boolean)
        .join(' › ');
      for (const benchmark of assertion.benchmarks ?? []) {
        for (const task of benchmark.tasks ?? []) {
          const hz = Number(task.throughput?.mean ?? NaN);
          results.push({
            file,
            test: testName,
            bench: task.name,
            hz,
          });
        }
      }
    }
  }
  return results;
}

function runBench(options, runDir) {
  const rawPath = path.join(runDir, 'bench-raw.json');
  const vitest = path.join(options.appDir, 'node_modules', '.bin', 'vitest');
  const step = runStep(
    'bench',
    vitest,
    [
      'bench',
      '--run',
      '--exclude',
      '**/.next/**',
      '--reporter=json',
      '--outputFile',
      rawPath,
    ],
    { cwd: options.appDir, runDir, timeoutMs: 15 * 60 * 1000 },
  );
  const budgets = readBudgets();
  const raw = readJson(rawPath, {});
  const measured = collectBench(raw, options.appDir);
  const missing = [];
  const entries = budgets.bench.entries.map((entry) => {
    const candidates = measured.filter((item) => {
      if (item.file !== entry.file) return false;
      if (entry.bench && item.bench !== entry.bench) return false;
      if (entry.benchPrefix && !item.bench.startsWith(entry.benchPrefix)) {
        return false;
      }
      if (entry.test && !item.test.includes(entry.test)) return false;
      return true;
    });
    const found = candidates[0];
    if (!found) {
      missing.push(entry.id);
      return { ...entry, hz: null, ratio: null, status: 'missing' };
    }
    const ratio = found.hz / entry.baselineHz;
    const status =
      ratio < budgets.bench.failRatio
        ? 'fail'
        : ratio < budgets.bench.warnRatio
          ? 'warn'
          : 'ok';
    return {
      id: entry.id,
      file: entry.file,
      bench: found.bench,
      test: found.test,
      baselineHz: entry.baselineHz,
      hz: Number(found.hz.toFixed(2)),
      ratio: Number(ratio.toFixed(3)),
      status,
    };
  });
  const failures = [];
  const warnings = [];
  if (step.exitCode !== 0) failures.push(`vitest bench exit ${step.exitCode}`);
  for (const id of missing) failures.push(`не найден бенчмарк ${id}`);
  for (const entry of entries) {
    if (entry.status === 'fail') {
      failures.push(
        `${entry.id}: ${entry.hz} Hz < ${Math.round(entry.baselineHz * budgets.bench.failRatio)} Hz (ratio ${entry.ratio})`,
      );
    } else if (entry.status === 'warn') {
      warnings.push(
        `${entry.id}: ratio ${entry.ratio} (warn < ${budgets.bench.warnRatio})`,
      );
    }
  }
  const exitCode = failures.length > 0 ? 1 : 0;
  const bench = {
    step: 'bench',
    exitCode,
    baselineAt: budgets.bench.baselineAt,
    source: budgets.bench.source,
    warnRatio: budgets.bench.warnRatio,
    failRatio: budgets.bench.failRatio,
    entries,
    failures,
    warnings,
    artifacts: { raw: 'bench-raw.json' },
  };
  fs.writeFileSync(
    path.join(runDir, 'bench.json'),
    `${JSON.stringify(bench, null, 2)}\n`,
  );
  return bench;
}

function webMetrics(webJson) {
  const metrics = new Map();
  for (const annotation of webJson?.annotations ?? []) {
    const d = annotation.description ?? '';
    const js = /JS (\d+) B/.exec(d);
    const html = /HTML (\d+) B/.exec(d);
    const rsc = /RSC (\d+) B/.exec(d);
    if (annotation.type === 'web-vitals') {
      const route =
        /^(\/[^:]+):/.exec(d)?.[1] ??
        /@perf (\/[^:]+):/.exec(annotation.test ?? '')?.[1] ??
        'route';
      if (js) metrics.set(`${route} JS`, Number(js[1]));
      const lcp = /LCP (\d+) ms/.exec(d);
      if (lcp) metrics.set(`${route} LCP`, Number(lcp[1]));
      const cls = /CLS ([0-9.]+)/.exec(d);
      if (cls) metrics.set(`${route} CLS`, Number(cls[1]));
    } else if (annotation.type === 'character-js') {
      if (js) metrics.set('/character/<id> JS', Number(js[1]));
    } else if (annotation.type === 'character-input') {
      const inp = /INP ввода (\d+) мс/.exec(d);
      const commits = /коммитов на keystroke: (\d+)/.exec(d);
      if (inp) metrics.set('/character/<id> INP', Number(inp[1]));
      if (commits) metrics.set('/character/<id> commits', Number(commits[1]));
    } else if (annotation.type === 'share-page') {
      if (js) metrics.set('/share/<token> JS', Number(js[1]));
      if (html) metrics.set('/share/<token> HTML', Number(html[1]));
      if (rsc) metrics.set('/share/<token> RSC', Number(rsc[1]));
    } else if (annotation.type === 'boot-screen') {
      const lcp = /LCP (\d+) ms/.exec(d);
      if (lcp) metrics.set('/ LCP', Number(lcp[1]));
    }
  }
  return metrics;
}

function loadMetrics(loadJson) {
  const metrics = new Map();
  if (!loadJson) return metrics;
  const results = loadJson.medians
    ? readLoadResults({ results: loadJson.medians })
    : readLoadResults(loadJson);
  for (const item of results) {
    if (item.rps !== null && item.rps !== undefined) {
      metrics.set(`load ${item.name} rps`, item.rps);
    }
    if (item.p95 !== null && item.p95 !== undefined) {
      metrics.set(`load ${item.name} p95`, item.p95);
    }
    if (item.p99 !== null && item.p99 !== undefined) {
      metrics.set(`load ${item.name} p99`, item.p99);
    }
    if (item.loopP99 !== null && item.loopP99 !== undefined) {
      metrics.set(`load ${item.name} loop p99`, item.loopP99);
    }
  }
  return metrics;
}

function benchMetrics(benchJson) {
  const metrics = new Map();
  for (const entry of benchJson?.entries ?? []) {
    if (typeof entry.hz === 'number')
      metrics.set(`bench ${entry.id}`, entry.hz);
  }
  return metrics;
}

function readBaselineMetrics(compareDir, current) {
  const metrics = new Map();
  const rawWeb =
    readJson(path.join(compareDir, 'web.json')) ??
    readJson(path.join(compareDir, 'perf-web.json'));
  const prevWeb = rawWeb
    ? rawWeb.annotations
      ? rawWeb
      : rawWeb.suites
        ? {
            annotations: collectWebAnnotations(rawWeb),
            summary: readJson(path.join(compareDir, 'summary.json'), {}),
          }
        : null
    : null;
  if (prevWeb) {
    for (const [key, value] of webMetrics(prevWeb)) metrics.set(key, value);
  }
  const prevLoad = readJson(path.join(compareDir, 'load.json'));
  for (const [key, value] of loadMetrics(prevLoad)) metrics.set(key, value);
  const prevBench = readJson(path.join(compareDir, 'bench.json'));
  for (const [key, value] of benchMetrics(prevBench)) metrics.set(key, value);
  return metrics;
}

function currentMetrics({ web, load, bench }) {
  const metrics = new Map();
  if (web) for (const [key, value] of webMetrics(web)) metrics.set(key, value);
  if (load)
    for (const [key, value] of loadMetrics(load)) metrics.set(key, value);
  if (bench)
    for (const [key, value] of benchMetrics(bench)) metrics.set(key, value);
  return metrics;
}

function formatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(2).replace(/\.00$/, '');
}

function renderCompare(baseline, current) {
  const keys = [...new Set([...baseline.keys(), ...current.keys()])];
  const lines = [
    '| Метрика | Baseline | Сейчас | Δ |',
    '| --- | --- | --- | --- |',
  ];
  for (const key of keys) {
    const prev = baseline.get(key);
    const cur = current.get(key);
    let delta = '—';
    if (typeof prev === 'number' && typeof cur === 'number' && prev !== 0) {
      const percent = ((cur - prev) / prev) * 100;
      delta = `${percent >= 0 ? '+' : ''}${percent.toFixed(1)} %`;
    }
    lines.push(
      `| ${key} | ${formatNumber(prev)} | ${formatNumber(cur)} | ${delta} |`,
    );
  }
  return lines;
}

function renderSummary({ env, web, load, bench, compare }) {
  const lines = [];
  lines.push(`# Перф-прогон ${env.stamp}`);
  lines.push('');
  lines.push(
    `- Приложение: \`${env.appDir}\`; коммит \`${env.commit ?? 'нет'}\`; BUILD_ID \`${env.buildId ?? 'нет'}\`; ветка \`${env.branch ?? '—'}\`${env.dirty ? ' (грязное дерево)' : ''}`,
  );
  lines.push(
    `- Стенд: \`${env.hostname}\`, ${env.cpu} × ${env.cpuCount}, ${(env.totalMemBytes / 1024 ** 3).toFixed(1)} GiB, ${env.platform} ${env.release}; Node ${env.node}`,
  );
  lines.push(`- Время: ${env.createdAt}`);
  lines.push('');

  if (web) {
    const s = web.summary ?? {};
    lines.push('## @perf');
    lines.push('');
    lines.push(
      `- Итог: ${web.exitCode === 0 ? 'PASS' : 'FAIL'} — ${s.passed ?? '?'}/${s.total ?? '?'} тестов, exit ${web.exitCode}, ${web.durationMs} мс`,
    );
    if (Array.isArray(s.failures) && s.failures.length > 0) {
      lines.push(`- Падения: ${s.failures.join('; ')}`);
    }
    if (web.annotations?.length) {
      lines.push('');
      lines.push('| Тест | Метрика |');
      lines.push('| --- | --- |');
      for (const annotation of web.annotations) {
        lines.push(`| ${annotation.test} | ${annotation.description} |`);
      }
    }
    lines.push('');
  }

  if (load) {
    const thresholds = loadThresholds();
    lines.push('## test:load');
    lines.push('');
    lines.push(
      `- Итог: ${load.exitCode === 0 ? 'PASS' : 'FAIL'}; прогонов: ${load.runs?.length ?? 1}`,
    );
    if (load.runs?.length > 1) {
      lines.push('- Значения — медиана по прогонам (D6).');
    }
    lines.push('');
    lines.push(
      '| Сценарий | RPS | p95, мс | p99, мс | loop p99, мс | Порог | Статус |',
    );
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    const results = load.medians ?? load.runs?.[0]?.results ?? [];
    for (const item of results) {
      const limits = thresholds[item.name] ?? {};
      const limitText = [
        limits.rps !== undefined ? `rps ≥ ${limits.rps}` : null,
        limits.p95Ms !== undefined ? `p95 ≤ ${limits.p95Ms}` : null,
        limits.p99Ms !== undefined ? `p99 ≤ ${limits.p99Ms}` : null,
        limits.loopP99Ms !== undefined ? `loop ≤ ${limits.loopP99Ms}` : null,
      ]
        .filter(Boolean)
        .join(', ');
      const failed =
        (limits.rps !== undefined &&
          item.rps !== null &&
          item.rps < limits.rps) ||
        (limits.p95Ms !== undefined &&
          item.p95 !== null &&
          item.p95 > limits.p95Ms) ||
        (limits.p99Ms !== undefined &&
          item.p99 !== null &&
          item.p99 > limits.p99Ms) ||
        (limits.loopP99Ms !== undefined &&
          item.loopP99 !== null &&
          item.loopP99 > limits.loopP99Ms);
      lines.push(
        `| ${item.name} | ${formatNumber(item.rps)} | ${formatNumber(item.p95)} | ${formatNumber(item.p99)} | ${formatNumber(item.loopP99)} | ${limitText} | ${failed ? 'FAIL' : 'ok'} |`,
      );
    }
    if (load.failures?.length) {
      lines.push('');
      lines.push(`- Нарушения: ${load.failures.join('; ')}`);
    }
    lines.push('');
  }

  if (bench) {
    lines.push('## bench');
    lines.push('');
    lines.push(
      `- Итог: ${bench.exitCode === 0 ? 'PASS' : 'FAIL'}; baseline ${bench.baselineAt}; warn < ${Math.round(bench.warnRatio * 100)} %, fail < ${Math.round(bench.failRatio * 100)} %`,
    );
    lines.push('');
    lines.push('| Бенчмарк | Baseline, Hz | Сейчас, Hz | Ratio | Статус |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const entry of bench.entries) {
      lines.push(
        `| ${entry.id} | ${formatNumber(entry.baselineHz)} | ${formatNumber(entry.hz)} | ${entry.ratio ?? '—'} | ${entry.status} |`,
      );
    }
    if (bench.failures?.length) {
      lines.push('');
      lines.push(`- Нарушения: ${bench.failures.join('; ')}`);
    }
    if (bench.warnings?.length) {
      lines.push(`- Предупреждения: ${bench.warnings.join('; ')}`);
    }
    lines.push('');
  }

  if (compare) {
    lines.push(`## Сравнение с baseline (\`${compare.dir}\`)`);
    lines.push('');
    lines.push(...compare.lines);
    lines.push('');
  }

  lines.push('## Артефакты');
  lines.push('');
  lines.push(
    '- `env.json`, `summary.md`; `web.json` (+ `perf-web.json`, `summary.json`, `perf-web.log`); `load.json` (+ `load.md`/`load-<i>/`); `bench.json` (+ `bench-raw.json`); `failures/` при падениях.',
  );
  lines.push('');
  return `${lines.join('\n')}\n`;
}

function latestRunDir(appDir) {
  const base = path.join(appDir, '.perf-results');
  if (!fs.existsSync(base)) return null;
  const dirs = fs
    .readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .reverse();
  return dirs.length > 0 ? path.join(base, dirs[0]) : null;
}

function readRun(dir) {
  const env = readJson(path.join(dir, 'env.json'), {});
  const web =
    readJson(path.join(dir, 'web.json')) ??
    (fs.existsSync(path.join(dir, 'perf-web.json')) ||
    fs.existsSync(path.join(dir, 'summary.json'))
      ? {
          annotations: collectWebAnnotations(
            readJson(path.join(dir, 'perf-web.json'), {}),
          ),
          summary: readJson(path.join(dir, 'summary.json'), {}),
        }
      : null);
  const load = readJson(path.join(dir, 'load.json'));
  const bench = readJson(path.join(dir, 'bench.json'));
  return { dir, env, web, load, bench };
}

function renderTrend(appDir, limit = 30) {
  const base = path.join(appDir, '.perf-results');
  if (!fs.existsSync(base)) return 'Нет прогонов в .perf-results/.';
  const dirs = fs
    .readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .slice(-limit);
  const rows = [];
  for (const name of dirs) {
    const dir = path.join(base, name);
    const load = readJson(path.join(dir, 'load.json'));
    const bench = readJson(path.join(dir, 'bench.json'));
    const share = (load?.medians ?? readLoadResults(load)).find(
      (item) => item.name === 'share-page',
    );
    const benchEntry = bench?.entries?.find(
      (entry) => entry.id === 'normalize-character',
    );
    rows.push({
      stamp: name,
      shareRps: share?.rps ?? null,
      shareP95: share?.p95 ?? null,
      normalizeHz: benchEntry?.hz ?? null,
    });
  }
  const lines = [
    '| Прогон | share-page RPS | share-page p95, мс | normalize Hz |',
    '| --- | --- | --- | --- |',
  ];
  for (const row of rows) {
    lines.push(
      `| ${row.stamp} | ${formatNumber(row.shareRps)} | ${formatNumber(row.shareP95)} | ${formatNumber(row.normalizeHz)} |`,
    );
  }
  return lines.join('\n');
}

function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.command === 'report') {
    const dir = options.outDir || latestRunDir(options.appDir);
    if (!dir) {
      console.error('report: нет прогонов в .perf-results/');
      process.exitCode = 1;
      return;
    }
    const run = readRun(dir);
    if (options.trend) {
      console.log(renderTrend(options.appDir));
      return;
    }
    if (options.compare) {
      const baseline = readBaselineMetrics(options.compare, run);
      const current = currentMetrics(run);
      console.log(renderCompare(baseline, current).join('\n'));
      return;
    }
    const summaryFile = path.join(dir, 'summary.md');
    if (fs.existsSync(summaryFile)) {
      process.stdout.write(fs.readFileSync(summaryFile, 'utf8'));
    } else {
      console.log(JSON.stringify(run, null, 2));
    }
    return;
  }

  const stamp = stampOf();
  const runDir =
    options.outDir || path.join(options.appDir, '.perf-results', stamp);
  fs.mkdirSync(runDir, { recursive: true });
  const env = writeEnv(runDir, options);

  const steps =
    options.command === 'all' ? ['web', 'load', 'bench'] : [options.command];
  const result = { web: null, load: null, bench: null };
  for (const step of steps) {
    if (step === 'web') result.web = runWeb(options, runDir);
    else if (step === 'load') result.load = runLoad(options, runDir);
    else if (step === 'bench') result.bench = runBench(options, runDir);
  }

  let compare = null;
  if (options.compare) {
    const baseline = readBaselineMetrics(options.compare, result);
    const current = currentMetrics(result);
    const lines = renderCompare(baseline, current);
    compare = { dir: options.compare, lines };
    fs.writeFileSync(path.join(runDir, 'compare.md'), `${lines.join('\n')}\n`);
  }

  const summary = renderSummary({ env, ...result, compare });
  fs.writeFileSync(path.join(runDir, 'summary.md'), summary);
  if (result.web) {
    fs.writeFileSync(
      path.join(runDir, 'web.json'),
      `${JSON.stringify(result.web, null, 2)}\n`,
    );
  }
  if (result.load) {
    fs.writeFileSync(
      path.join(runDir, 'load.json'),
      `${JSON.stringify(result.load, null, 2)}\n`,
    );
  }
  if (result.bench) {
    fs.writeFileSync(
      path.join(runDir, 'bench.json'),
      `${JSON.stringify(result.bench, null, 2)}\n`,
    );
  }

  console.log(`[perf-run] артефакты: ${runDir}`);
  const failed = steps.some((step) => result[step]?.exitCode !== 0);
  if (failed) {
    console.error('[perf-run] есть упавшие шаги; см. failures/ и summary.md');
    process.exitCode = 1;
  }
}

main();
