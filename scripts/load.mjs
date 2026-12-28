#!/usr/bin/env node
// ============================================================================
//  scripts/load.mjs — HTTP-нагрузка на production-сборку DigitalCharsheets
//
//  Поднимает одноразовый `next start` с временным DCS_DATA_DIR, сидит
//  пользователей и листы по HTTP и гоняет сценарии autocannon. Пишет JSON и
//  markdown-сводку в .perf-results/, чтобы цифры до/после сравнивались, а не
//  вспоминались.
//
//  По умолчанию — report-only: ошибки и non-2xx попадают в отчёт, но прогон не
//  падает. Пороги включаются отдельно (--assert) после калибровки.
//
//  Замеры на 9p (рабочая копия на D:) не показательны: для этого есть
//  --app-dir с полной копией репозитория на ext4.
// ============================================================================
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import autocannon from 'autocannon';

import { seedPartyFixture } from './lib/load-parties-fixture.mjs';
import {
  buildPartyScenarios,
  PARTY_SCENARIOS,
} from './lib/load-parties-scenarios.mjs';
import { loadThresholds } from './lib/perf-budgets.mjs';
import {
  delay,
  freePort,
  PERF_PASSWORD,
  randomId,
  seedBigShare,
  seedUsers,
  startPerfServer,
} from './lib/perf-http.mjs';

const STANDARD_SCENARIOS = [
  'read-list',
  'save-own',
  'save-parallel',
  'mixed',
  'login-storm',
  'share-page',
];
const ALL_SCENARIOS = [...STANDARD_SCENARIOS, ...PARTY_SCENARIOS];
const DEFAULT_SCENARIOS = STANDARD_SCENARIOS;

let activeServer = null;

/**
 * Калиброванные пороги (стенд 50 VU × 10 листов, warmup 3 с) читаются из
 * `perf/budgets.json` — единственного источника чисел. Отсутствие или порча
 * манифеста — ошибка запуска, а не молчаливый дефолт.
 */
const THRESHOLDS = loadThresholds();

const DEFAULTS = {
  appDir: process.cwd(),
  dataDir: '',
  outDir: '',
  port: 0,
  vus: 50,
  sheets: 10,
  duration: 10,
  warmup: 0,
  scenarios: DEFAULT_SCENARIOS,
  partyTables: 100,
  partyScenes: 30,
  partyActiveTables: null,
  bigShare: false,
  keepData: false,
  threadpoolSize: 0,
  assert: false,
};

function usage() {
  return `Использование: node scripts/load.mjs [флаги]

  --app-dir DIR     каталог собранного приложения (по умолчанию cwd);
                    для честных замеров — полная копия на ext4
  --data-dir DIR    временный data-dir (по умолчанию mkdtemp в os.tmpdir)
  --out DIR         каталог отчётов (по умолчанию .perf-results/<время>)
  --port PORT       порт сервера (по умолчанию свободный)
  --vus N           параллельных клиентов (по умолчанию 50)
  --sheets N        листов на пользователя (по умолчанию 10)
  --duration SEC    длительность сценария (по умолчанию 10)
  --warmup SEC      прогрев сценария перед замером (по умолчанию 0)
  --scenarios LIST  через запятую: ${ALL_SCENARIOS.join(', ')}
  --party-tables N  столов в игровом профиле (по умолчанию 100)
  --party-scenes N  сцен на стол (по умолчанию 30)
  --party-active N  активных GM (по умолчанию 20, не больше столов)
  --big-share       профиль share-page на листе ≥ 50 КБ с историей
  --threadpool-size N  UV_THREADPOOL_SIZE сервера (по умолчанию системный, 4)
  --assert          exit 1, если сценарий не прошёл калиброванный порог
  --keep-data       не удалять временный data-dir
  -h, --help        эта справка`;
}

function parseArgs(argv) {
  const options = { ...DEFAULTS };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`Флаг ${arg} требует значение.`);
      index += 1;
      return value;
    };
    switch (arg) {
      case '--app-dir':
        options.appDir = path.resolve(next());
        break;
      case '--data-dir':
        options.dataDir = path.resolve(next());
        break;
      case '--out':
        options.outDir = path.resolve(next());
        break;
      case '--port':
        options.port = Number(next());
        break;
      case '--vus':
        options.vus = Number(next());
        break;
      case '--sheets':
        options.sheets = Number(next());
        break;
      case '--duration':
        options.duration = Number(next());
        break;
      case '--warmup':
        options.warmup = Number(next());
        break;
      case '--party-tables':
        options.partyTables = Number(next());
        break;
      case '--party-scenes':
        options.partyScenes = Number(next());
        break;
      case '--party-active':
        options.partyActiveTables = Number(next());
        break;
      case '--big-share':
        options.bigShare = true;
        break;
      case '--scenarios':
        options.scenarios = next()
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean);
        break;
      case '--threadpool-size':
        options.threadpoolSize = Number(next());
        break;
      case '--assert':
        options.assert = true;
        break;
      case '--keep-data':
        options.keepData = true;
        break;
      case '-h':
      case '--help':
        console.log(usage());
        process.exit(0);
        break;
      default:
        throw new Error(`Неизвестный флаг: ${arg}\n\n${usage()}`);
    }
  }
  for (const key of [
    'vus',
    'sheets',
    'duration',
    'partyTables',
    'partyScenes',
  ]) {
    if (!Number.isInteger(options[key]) || options[key] < 1) {
      throw new Error(`--${key} должен быть положительным целым.`);
    }
  }
  if (!Number.isInteger(options.warmup) || options.warmup < 0) {
    throw new Error('--warmup должен быть целым >= 0.');
  }
  if (options.partyActiveTables === null) {
    options.partyActiveTables = Math.min(20, options.partyTables);
  }
  if (
    !Number.isInteger(options.partyActiveTables) ||
    options.partyActiveTables < 1
  ) {
    throw new Error('--party-active должен быть положительным целым.');
  }
  if (options.partyActiveTables > options.partyTables) {
    throw new Error('--party-active не может быть больше --party-tables.');
  }
  const unknown = options.scenarios.filter(
    (name) => !ALL_SCENARIOS.includes(name),
  );
  if (unknown.length > 0) {
    throw new Error(`Неизвестные сценарии: ${unknown.join(', ')}`);
  }
  return options;
}

function round(value, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function runAutocannon(options, label) {
  return new Promise((resolve, reject) => {
    const instance = autocannon(options, (error, result) => {
      if (error) reject(new Error(`${label}: ${error.message}`));
      else resolve(result);
    });
    instance.on('reqError', (error) => {
      process.stderr.write(
        `[perf] ${label}: ошибка запроса ${error.message}\n`,
      );
    });
  });
}

function clientAssigner() {
  let index = 0;
  return () => {
    const current = index;
    index += 1;
    return current;
  };
}

/**
 * Номер виртуального пользователя из заголовка, который ставит setupClient.
 * На первом построении запроса заголовка ещё нет: setupRequest вызывается
 * раньше setupClient, поэтому нужен безопасный ноль, иначе падает весь прогон.
 */
function summarize(result) {
  const statuses = {};
  for (const [code, stats] of Object.entries(result.statusCodeStats ?? {})) {
    statuses[code] = stats?.count ?? 0;
  }
  const summary = {
    requests: result.requests?.total ?? 0,
    rps: round(result.requests?.average ?? 0),
    bytes: result.throughput?.total ?? 0,
    errors: result.errors ?? 0,
    non2xx: result.non2xx ?? 0,
    timeouts: result.timeouts ?? 0,
    statuses,
    latencyMs: {
      p50: round(result.latency?.p50 ?? 0, 3),
      // autocannon не считает ровно p95: p97_5 — консервативная замена.
      p95: round(result.latency?.p97_5 ?? 0, 3),
      p99: round(result.latency?.p99 ?? 0, 3),
      max: round(result.latency?.max ?? 0, 3),
    },
  };
  if (result.extra) summary.extra = result.extra;
  return summary;
}

function scenario(name, run) {
  return { name, run };
}

function buildScenarios({ users, vus, duration, baseUrl }) {
  const list = [];

  list.push(
    scenario('read-list', async (seconds = duration) => {
      const next = clientAssigner();
      return runAutocannon(
        {
          url: baseUrl,
          connections: vus,
          duration: seconds,
          timeout: 30,
          setupClient(client) {
            const index = next();
            const user = users[index % users.length];
            client.setRequests([
              {
                method: 'GET',
                path: '/api/characters',
                headers: { cookie: user.cookie },
              },
            ]);
          },
        },
        'read-list',
      );
    }),
  );

  const saveScenario = (name, sheetIndexFor) => {
    const next = clientAssigner();
    return scenario(name, (seconds = duration) =>
      runAutocannon(
        {
          url: baseUrl,
          connections: vus,
          duration: seconds,
          timeout: 30,
          setupClient(client) {
            const index = next();
            const user = users[index % users.length];
            const sheet = user.sheets[sheetIndexFor(index, user)];
            let seq = 0;
            client.setRequests([
              {
                method: 'PUT',
                path: `/api/characters/${sheet}`,
                headers: {
                  cookie: user.cookie,
                  'content-type': 'application/json',
                  // PUT — частичное обновление и требует If-Match (иначе 428);
                  // для синтетической нагрузки версия не важна.
                  'if-match': '*',
                },
                body: JSON.stringify({
                  __page: name,
                  __seq: 1,
                  notes: `${name} 1`,
                }),
                setupRequest(request) {
                  seq += 1;
                  request.body = JSON.stringify({
                    __page: name,
                    __seq: seq,
                    notes: `${name} ${seq}`,
                  });
                  return request;
                },
              },
            ]);
          },
        },
        name,
      ),
    );
  };

  list.push(saveScenario('save-own', () => 0));
  list.push(
    saveScenario('save-parallel', (index, user) => {
      // Каждое соединение пишет свой лист: глобальный лок всё равно сериализует
      // записи, и сценарий показывает именно это.
      return index % user.sheets.length;
    }),
  );

  list.push(
    scenario('mixed', async (seconds = duration) => {
      const next = clientAssigner();
      return runAutocannon(
        {
          url: baseUrl,
          connections: vus,
          duration: seconds,
          timeout: 30,
          setupClient(client) {
            const index = next();
            const user = users[index % users.length];
            const read = {
              method: 'GET',
              path: '/api/characters',
              headers: { cookie: user.cookie },
            };
            let seq = 0;
            const write = {
              method: 'PUT',
              path: `/api/characters/${user.sheets[0]}`,
              headers: {
                cookie: user.cookie,
                'content-type': 'application/json',
                'if-match': '*',
              },
              setupRequest(request) {
                seq += 1;
                request.body = JSON.stringify({
                  __page: 'mixed',
                  __seq: seq,
                  notes: `mixed ${seq}`,
                });
                return request;
              },
            };
            client.setRequests([
              read,
              { ...read },
              { ...read },
              { ...read },
              write,
            ]);
          },
        },
        'mixed',
      );
    }),
  );

  list.push(
    scenario('login-storm', async (seconds = duration) => {
      const next = clientAssigner();
      return runAutocannon(
        {
          url: baseUrl,
          connections: vus,
          duration: seconds,
          timeout: 30,
          setupClient(client) {
            const index = next();
            const user = users[index % users.length];
            client.setRequests([
              {
                method: 'POST',
                path: '/api/auth',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  username: user.username,
                  password: PERF_PASSWORD,
                }),
              },
            ]);
          },
        },
        'login-storm',
      );
    }),
  );

  list.push(
    scenario('share-page', async (seconds = duration) => {
      const next = clientAssigner();
      const tokens = users.map((user) => user.shares[0]).filter(Boolean);
      if (tokens.length === 0)
        throw new Error('Нет share-токенов для сценария.');
      return runAutocannon(
        {
          url: baseUrl,
          connections: vus,
          duration: seconds,
          timeout: 30,
          setupClient(client) {
            const index = next();
            client.setRequests([
              {
                method: 'GET',
                path: `/share/${tokens[index % tokens.length]}`,
              },
            ]);
          },
        },
        'share-page',
      );
    }),
  );

  return list;
}

function partyExtraLines(results) {
  const withExtra = results.filter((item) => item.summary.extra);
  if (withExtra.length === 0) return [];
  const lines = ['', '## Игровой профиль', ''];
  for (const item of withExtra) {
    const extra = item.summary.extra;
    const clients = extra.clients ?? {};
    const writes = extra.writes ?? {};
    const rss = extra.rssKb ?? {};
    const setup = extra.setup ?? {};
    const kinds = Object.entries(extra.requests?.byKind ?? {}).filter(
      ([, stats]) => (stats.requests ?? 0) > 0,
    );
    lines.push(`### ${item.name}`);
    lines.push(
      `- Клиенты: ${clients.screens ?? 0} экранов ` +
        `(обзор ${clients.screenTabs?.overview ?? 0}, сцены ${clients.screenTabs?.scenes ?? 0}), ` +
        `${clients.tvs ?? 0} ТВ, ${clients.gms ?? 0} GM.`,
    );
    lines.push(
      `- ТВ: открыто ${clients.tvOpened ?? 0}, ready ${clients.tvReady ?? 0}, ` +
        `changed ${clients.tvChangedEvents ?? 0}, payload GET ${clients.tvPayloadGets ?? 0}, ` +
        `drop ${clients.tvDropped ?? 0}.`,
    );
    lines.push(
      `- Подготовка: ${extra.timing?.setupMs ?? 0} мс, ${setup.requests ?? 0} запросов; ` +
        `замер: ${extra.timing?.measuredMs ?? 0} мс.`,
    );
    lines.push(
      `- GM: PATCH ${writes.gmPatches ?? 0}, сцена ${writes.sceneWrites ?? 0}, ` +
        `стол ${writes.partyWrites ?? 0}, бэкап сцены ${writes.sceneBackupWrites ?? 0}, ` +
        `бэкап стола ${writes.partyBackupWrites ?? 0}, конфликты ${writes.conflicts ?? 0}.`,
    );
    if (rss.start !== undefined) {
      lines.push(
        `- RSS: старт ${rss.start ?? '—'} КБ, пик ${rss.peak ?? '—'} КБ, конец ${rss.end ?? '—'} КБ.`,
      );
    }
    if (kinds.length > 0) {
      lines.push(
        '',
        '| Вид запроса | Запросов | p95, мс | errors | non2xx |',
        '| --- | --- | --- | --- | --- |',
      );
      for (const [kind, stats] of kinds) {
        lines.push(
          `| ${kind} | ${stats.requests} | ${stats.latencyMs?.p95 ?? 0} | ${stats.errors ?? 0} | ${stats.non2xx ?? 0} |`,
        );
      }
    }
    lines.push('');
  }
  return lines;
}

function commitOf(appDir) {
  for (const dir of [process.cwd(), appDir]) {
    try {
      return execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim();
    } catch {
      // Копия на ext4 может быть без .git — это нормально.
    }
  }
  return null;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir =
    options.outDir || path.join(process.cwd(), '.perf-results', stamp);
  fs.mkdirSync(outDir, { recursive: true });

  const dataDir =
    options.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'dcs-load-'));
  fs.mkdirSync(dataDir, { recursive: true });
  const loopDelayFile = path.join(outDir, 'loop-delay.json');
  const port = options.port || (await freePort());

  const server = await startPerfServer({
    appDir: options.appDir,
    dataDir,
    port,
    loopDelayFile,
    env: options.threadpoolSize
      ? { UV_THREADPOOL_SIZE: String(options.threadpoolSize) }
      : {},
  });
  activeServer = server;

  const startedAt = new Date();
  const startedMs = Date.now();
  const needsStandard = options.scenarios.some((name) =>
    STANDARD_SCENARIOS.includes(name),
  );
  const needsParty = options.scenarios.some((name) =>
    PARTY_SCENARIOS.includes(name),
  );
  if (options.bigShare && !needsStandard) {
    throw new Error('--big-share доступен только со стандартными сценариями.');
  }

  const users = needsStandard
    ? await seedUsers({
        baseUrl: server.baseUrl,
        count: options.vus,
        sheets: options.sheets,
        prefix: `load-${randomId()}`,
        withShares: options.scenarios.includes('share-page'),
        onProgress: (message) => process.stdout.write(`[perf] ${message}\n`),
      })
    : [];

  if (options.bigShare) {
    const owner = users[0];
    if (!owner) throw new Error('Нет пользователя для большого листа.');
    const big = await seedBigShare(
      server.baseUrl,
      owner.cookie,
      `big-share ${randomId()}`,
    );
    owner.shares = [big.token];
    process.stdout.write(
      `[perf] большой лист: id=${big.characterId}, token=${big.token.slice(0, 8)}…\n`,
    );
  }

  let partyFixture = null;
  let partyScenarios = [];
  if (needsParty) {
    process.stdout.write(
      `[perf] игровой профиль: ${options.partyTables} столов × ` +
        `${options.partyScenes} сцен, активных GM ${options.partyActiveTables}...\n`,
    );
    partyFixture = await seedPartyFixture({
      baseUrl: server.baseUrl,
      tables: options.partyTables,
      scenesPerTable: options.partyScenes,
      activeTables: options.partyActiveTables,
      prefix: `tl-${randomId()}`,
      onProgress: (message) => process.stdout.write(`[perf] ${message}\n`),
    });
    partyScenarios = buildPartyScenarios({
      fixture: partyFixture,
      baseUrl: server.baseUrl,
      dataDir,
      serverPid: server.child.pid,
      duration: options.duration,
      onProgress: (message) => process.stdout.write(`[perf] ${message}\n`),
    });
  }

  const standardScenarios = needsStandard
    ? buildScenarios({
        users,
        vus: options.vus,
        duration: options.duration,
        baseUrl: server.baseUrl,
      })
    : [];
  const scenarios = [...standardScenarios, ...partyScenarios].filter((entry) =>
    options.scenarios.includes(entry.name),
  );
  const missingThresholds = scenarios
    .filter((entry) => !THRESHOLDS[entry.name])
    .map((entry) => entry.name);
  if (missingThresholds.length > 0) {
    if (options.assert) {
      throw new Error(
        `В perf/budgets.json нет порогов для сценариев: ${missingThresholds.join(', ')}`,
      );
    }
    process.stdout.write(
      `[perf] без калиброванных порогов (report-only): ${missingThresholds.join(', ')}\n`,
    );
  }

  const results = [];
  for (const entry of scenarios) {
    process.stdout.write(`[perf] сценарий ${entry.name}...\n`);
    if (options.warmup > 0) {
      process.stdout.write(
        `[perf] прогрев ${entry.name} ${options.warmup} с...\n`,
      );
      await entry.run(options.warmup);
    }
    await server.resetLoopDelay();
    const raw = await entry.run();
    const loopDelay = await server.readLoopDelay();
    results.push({
      name: entry.name,
      summary: summarize(raw),
      loopDelay,
    });
    const summary = results[results.length - 1].summary;
    process.stdout.write(
      `[perf] ${entry.name}: ${summary.rps} req/s, p95 ${summary.latencyMs.p95} мс, ` +
        `p99 ${summary.latencyMs.p99} мс, ` +
        `errors ${summary.errors}, non2xx ${summary.non2xx}, statuses ${JSON.stringify(summary.statuses)}, ` +
        `loop p99 ${loopDelay?.p99Ms ?? '?'} мс\n`,
    );
    await delay(500);
  }

  const failures = [];
  for (const item of results) {
    const { summary } = item;
    const limits = THRESHOLDS[item.name] ?? {};
    if (summary.errors > 0) {
      failures.push(`${item.name}: errors ${summary.errors}`);
    }
    if (summary.non2xx > 0) {
      failures.push(`${item.name}: non2xx ${summary.non2xx}`);
    }
    if (limits.rps !== undefined && summary.rps < limits.rps) {
      failures.push(`${item.name}: rps ${summary.rps} < ${limits.rps}`);
    }
    if (limits.p95Ms !== undefined && summary.latencyMs.p95 > limits.p95Ms) {
      failures.push(
        `${item.name}: p95 ${summary.latencyMs.p95} > ${limits.p95Ms}`,
      );
    }
    if (limits.p99Ms !== undefined && summary.latencyMs.p99 > limits.p99Ms) {
      failures.push(
        `${item.name}: p99 ${summary.latencyMs.p99} > ${limits.p99Ms}`,
      );
    }
    if (
      limits.loopP99Ms !== undefined &&
      (item.loopDelay?.p99Ms ?? 0) > limits.loopP99Ms
    ) {
      failures.push(
        `${item.name}: loop p99 ${item.loopDelay?.p99Ms} > ${limits.loopP99Ms}`,
      );
    }
  }

  const report = {
    meta: {
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - startedMs,
      appDir: options.appDir,
      dataDir,
      node: process.version,
      commit: commitOf(options.appDir),
      profile: {
        vus: options.vus,
        sheetsPerUser: options.sheets,
        durationSec: options.duration,
        scenarios: scenarios.map((entry) => entry.name),
        threadpoolSize: options.threadpoolSize || 'default',
        warmupSec: options.warmup,
        standard: needsStandard,
        party: partyFixture?.plan ?? null,
      },
      thresholds: THRESHOLDS,
      missingThresholds,
      gate: { asserted: options.assert, failures },
      note:
        options.appDir === process.cwd()
          ? 'приложение запущено из рабочей копии (проверьте ФС: 9p искажает цифры)'
          : 'приложение запущено из указанного --app-dir',
    },
    results,
  };

  const jsonFile = path.join(outDir, 'load.json');
  fs.writeFileSync(jsonFile, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  const lines = [
    '# Нагрузочный прогон',
    '',
    `- Когда: ${report.meta.startedAt}`,
    `- Приложение: \`${report.meta.appDir}\``,
    `- Данные: \`${report.meta.dataDir}\``,
    `- Node: ${report.meta.node}`,
    `- Коммит: ${report.meta.commit ?? 'нет .git'}`,
    ...(needsStandard
      ? [
          `- Профиль: ${options.vus} VU × ${options.sheets} листов, ${options.duration} с на сценарий`,
        ]
      : []),
    ...(partyFixture
      ? [
          `- Игровой профиль: ${partyFixture.plan.tables} столов × ` +
            `${partyFixture.plan.scenesPerTable} сцен, ` +
            `${partyFixture.plan.screens.total} экранов, ` +
            `${partyFixture.plan.tvClients} ТВ, ` +
            `${partyFixture.plan.activeTables} активных GM`,
        ]
      : []),
    ...(missingThresholds.length > 0 && !options.assert
      ? [`- Без калиброванных порогов: ${missingThresholds.join(', ')}`]
      : []),
    '',
    '| Сценарий | RPS | p50, мс | p95 (p97.5), мс | p99, мс | errors | non2xx | статусы | loop p99, мс |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const item of results) {
    const { summary } = item;
    lines.push(
      `| ${item.name} | ${summary.rps} | ${summary.latencyMs.p50} | ${summary.latencyMs.p95} | ${summary.latencyMs.p99} | ${summary.errors} | ${summary.non2xx} | ${JSON.stringify(summary.statuses)} | ${item.loopDelay?.p99Ms ?? '—'} |`,
    );
  }
  lines.push('');
  lines.push(...partyExtraLines(results));
  if (options.assert) {
    lines.push(
      failures.length === 0
        ? 'Гейт: PASS (все пороги соблюдены).'
        : `Гейт: FAIL — ${failures.length} нарушений:\n${failures
            .map((failure) => `- ${failure}`)
            .join('\n')}`,
    );
  } else {
    lines.push(
      'Ошибки и non-2xx — факт прогона: запустите с --assert для гейта.',
    );
  }
  lines.push('');
  const mdFile = path.join(outDir, 'load.md');
  fs.writeFileSync(mdFile, lines.join('\n'), 'utf8');

  await server.stop();
  activeServer = null;
  if (!options.keepData && !options.dataDir) {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } else if (options.keepData) {
    process.stdout.write(`[perf] data-dir сохранён: ${dataDir}\n`);
  }

  process.stdout.write(`[perf] отчёт: ${jsonFile}\n[perf] сводка: ${mdFile}\n`);
  if (options.assert && failures.length > 0) {
    process.exitCode = 1;
  }
}

main().catch(async (error) => {
  console.error(
    `[perf] прогон не удался: ${error instanceof Error ? error.stack : String(error)}`,
  );
  try {
    await activeServer?.stop();
  } catch {
    // Сервер уже завершился или недоступен; исходная ошибка важнее.
  }
  process.exit(1);
});
