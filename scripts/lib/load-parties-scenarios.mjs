/**
 * ─── LANDMARK: PARTY LOAD SCENARIOS ─────────────────────────────────────────
 * Два сценария эталонного игрового профиля:
 *   • `party-idle`   — 100 ТВ на SSE и 200 экранов столов (100 обзоров и
 *     100 вкладок «Сцены») на одном табличном SSE на экран, без записывающих GM;
 *   • `party-active` — тот же зрительский фон плюс 20 GM в мастерской:
 *     движение токенов с шагом автосохранения и SSE GM-мастерской (статус
 *     эфира идёт по теме `party.display`, а не 10-секундным опросом).
 *
 * Экран стола больше не опрашивает ресурсы по 4 с: после начального GET он
 * открывает `/api/parties/<id>/events`, реагирует только на темы своих
 * ресурсов, а раз в 60 с делает safety-GET. Этот же сценарий — замер «до/после»
 * относительно baseline этапа 1. Начальные запросы (snapshot) вынесены в setup
 * и в измеряемый RPS не входят; измеритель охватывает установившийся трафик.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { RequestMetrics, round } from './load-metrics.mjs';
import { mapLimit } from './load-parties-fixture.mjs';
import { delay } from './perf-http.mjs';
import { createSseParser } from './sse-parser.mjs';

export const PARTY_SCENARIOS = ['party-idle', 'party-active'];

const SAFETY_INTERVAL_MS = 60_000;
const RUN_AUTOSAVE_MS = 900;
const SCREEN_SETUP_CONCURRENCY = 16;
const REQUEST_TIMEOUT_MS = 30_000;
const SSE_READY_TIMEOUT_MS = 30_000;
const LIVE_TOPICS = {
  meta: 'party.meta',
  roster: 'party.roster',
  journal: 'party.journal',
  scenes: 'party.scenes',
  display: 'party.display',
};

function parseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function requestJson(
  metrics,
  {
    kind,
    url,
    cookie,
    ip,
    method = 'GET',
    body,
    ifMatch,
    ifNoneMatch,
    extraHeaders,
    timeoutMs = REQUEST_TIMEOUT_MS,
  },
) {
  const headers = { ...extraHeaders };
  if (ip) headers['x-forwarded-for'] = ip;
  if (cookie) headers.cookie = cookie;
  if (ifMatch) headers['if-match'] = ifMatch;
  if (ifNoneMatch) headers['if-none-match'] = ifNoneMatch;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const started = performance.now();
  try {
    const response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    const bytes = Buffer.byteLength(text, 'utf8');
    metrics.record({
      kind,
      status: response.status,
      ms: performance.now() - started,
      bytes,
    });
    return {
      status: response.status,
      headers: response.headers,
      text,
      json: parseJson(text),
    };
  } catch (error) {
    metrics.recordError({
      kind,
      ms: performance.now() - started,
      timeout:
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError'),
    });
    return {
      status: 0,
      headers: null,
      text: '',
      json: null,
      error,
    };
  }
}

function requireSetup(response, label) {
  if (response.status === 0) {
    const reason =
      response.error instanceof Error ? response.error.message : 'network';
    throw new Error(`${label}: ${reason}`);
  }
  if (response.status >= 400) {
    throw new Error(`${label}: HTTP ${response.status}`);
  }
  return response;
}

function signature(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return `${stat.ino}:${stat.mtimeMs}:${stat.size}`;
  } catch {
    return null;
  }
}

function readRssKb(pid) {
  if (!pid) return null;
  try {
    const text = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
    const match = /^VmRSS:\s+(\d+)/m.exec(text);
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

function startRssSampler(pid) {
  const initial = readRssKb(pid);
  let peak = initial;
  const timer = setInterval(() => {
    const current = readRssKb(pid);
    if (current !== null)
      peak = peak === null ? current : Math.max(peak, current);
  }, 250);
  return {
    stop() {
      clearInterval(timer);
      const end = readRssKb(pid);
      if (peak === null) peak = end;
      else if (end !== null) peak = Math.max(peak, end);
      return { start: initial, peak, end };
    },
  };
}

function createRunState() {
  return {
    stopped: false,
    measuring: false,
    unexpected: [],
    cleanups: [],
    pending: new Set(),
    tvs: [],
    tableStreamClosers: [],
    tableStreams: {
      screen: {
        opened: 0,
        ready: 0,
        changed: 0,
        pings: 0,
        gone: 0,
        dropped: 0,
      },
      gm: { opened: 0, ready: 0, changed: 0, pings: 0, gone: 0, dropped: 0 },
    },
    tvOpened: 0,
    tvReady: 0,
    tvChanged: 0,
    tvPings: 0,
    tvGone: 0,
    tvDropped: 0,
    screenTabs: { overview: 0, scenes: 0 },
    writes: {
      gmPatches: 0,
      sceneWrites: 0,
      partyWrites: 0,
      sceneBackupWrites: 0,
      partyBackupWrites: 0,
      conflicts: 0,
    },
    background(task) {
      const promise = Promise.resolve()
        .then(task)
        .catch((error) => {
          this.unexpected.push(error);
        });
      this.pending.add(promise);
      promise.then(() => this.pending.delete(promise));
      return promise;
    },
    cleanup() {
      if (this.stopped) return;
      this.stopped = true;
      this.measuring = false;
      for (const cleanup of this.cleanups.splice(0)) {
        try {
          cleanup();
        } catch {
          // Таймер уже снят; остальные клиенты всё равно должны закрыться.
        }
      }
      for (const tv of this.tvs) {
        try {
          tv.stream?.close();
        } catch {
          // Соединение уже закрыто сервером.
        }
      }
    },
    async drain() {
      await Promise.allSettled([...this.pending]);
    },
  };
}

function openSse(url, headers, { label, onEvent, onClose }) {
  return new Promise((resolve, reject) => {
    let request = null;
    let response = null;
    let settled = false;
    let intentional = false;
    const timer = setTimeout(
      () => fail(new Error(`${label}: SSE не открылся за 30 с.`)),
      SSE_READY_TIMEOUT_MS,
    );

    function close() {
      intentional = true;
      clearTimeout(timer);
      try {
        response?.destroy();
      } catch {
        // уже закрыт
      }
      try {
        request?.destroy();
      } catch {
        // уже закрыт
      }
    }

    function fail(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      close();
      reject(error);
    }

    const parser = createSseParser((event, data) => {
      if (event === 'ready' && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ close });
      }
      onEvent(event, data);
    });

    request = http.request(
      url,
      {
        method: 'GET',
        agent: false,
        headers: {
          accept: 'text/event-stream',
          ...headers,
        },
      },
      (res) => {
        response = res;
        if (res.statusCode !== 200) {
          res.resume();
          fail(new Error(`${label}: SSE HTTP ${res.statusCode}`));
          return;
        }
        res.setEncoding('utf8');
        res.on('data', parser);
        res.on('end', () => {
          if (!settled) {
            fail(new Error(`${label}: SSE закрыт до ready`));
          } else if (!intentional) {
            onClose?.();
          }
        });
        res.on('error', (error) => {
          if (!settled) fail(error);
          else if (!intentional) onClose?.();
        });
      },
    );
    request.on('error', (error) => {
      if (!settled) fail(error);
      else if (!intentional) onClose?.();
    });
    request.end();
  });
}

function startRepeating(state, { intervalMs, initialDelayMs }, task) {
  let running = false;
  let interval = null;
  const fire = () => {
    if (state.stopped || running) return;
    running = true;
    state.background(async () => {
      try {
        await task();
      } finally {
        running = false;
      }
    });
  };
  const first = setTimeout(() => {
    if (state.stopped) return;
    fire();
    interval = setInterval(fire, intervalMs);
  }, initialDelayMs);
  state.cleanups.push(() => {
    clearTimeout(first);
    if (interval) clearInterval(interval);
  });
}

export function screenResources(table, tab) {
  const base = `/api/parties/${encodeURIComponent(table.partyId)}`;
  const detailTopics = [LIVE_TOPICS.meta, LIVE_TOPICS.journal];
  const display = {
    kind: 'screen.display',
    path: `${base}/display/visible`,
    topics: [LIVE_TOPICS.display],
  };
  if (tab === 'overview') {
    return [
      { kind: 'screen.detail', path: base, topics: detailTopics },
      {
        kind: 'screen.roster',
        path: `${base}/characters`,
        topics: [LIVE_TOPICS.roster],
      },
      {
        kind: 'screen.journal',
        path: `${base}/journal`,
        topics: [LIVE_TOPICS.journal],
      },
      display,
    ];
  }
  return [
    { kind: 'screen.detail', path: base, topics: detailTopics },
    {
      kind: 'screen.scenes',
      path: `${base}/scenes/visible`,
      topics: [LIVE_TOPICS.scenes],
    },
    display,
  ];
}

/** Темы из `changed`; `null` — старый формат без тем, будим все ресурсы. */
export function parseChangedTopics(data) {
  const parsed = parseJson(data);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const topics = parsed.topics;
  if (!Array.isArray(topics)) return null;
  return topics.filter((topic) => typeof topic === 'string');
}

export function resourceMatchesTopics(resourceTopics, topics) {
  if (topics === null || topics.length === 0) return true;
  return resourceTopics.some((topic) => topics.includes(topic));
}

function buildScreens({ fixture, baseUrl }) {
  const screens = [];
  let index = 0;
  for (const table of fixture.parties) {
    for (const [slot, tab] of [
      [0, 'overview'],
      [1, 'scenes'],
    ]) {
      const player = table.players[slot];
      screens.push({
        index,
        tab,
        table,
        player,
        eventsUrl: new URL(
          `/api/parties/${encodeURIComponent(table.partyId)}/events`,
          baseUrl,
        ).toString(),
        resources: screenResources(table, tab).map((resource) => ({
          ...resource,
          url: new URL(resource.path, baseUrl).toString(),
          etag: null,
          refreshing: false,
          pending: false,
        })),
      });
      index += 1;
    }
  }
  return screens;
}

function scheduleScreenResourceRefresh(screen, resource, state, loadMetrics) {
  if (state.stopped) return;
  if (resource.refreshing) {
    resource.pending = true;
    return;
  }
  resource.refreshing = true;
  state.background(async () => {
    try {
      do {
        resource.pending = false;
        const response = await requestJson(loadMetrics, {
          kind: resource.kind,
          url: resource.url,
          cookie: screen.player.cookie,
          ip: screen.player.ip,
          ifNoneMatch: resource.etag,
        });
        if (response.status === 200) {
          resource.etag = response.headers?.get('etag') ?? resource.etag;
        }
      } while (resource.pending && state.measuring && !state.stopped);
    } finally {
      resource.refreshing = false;
    }
  });
}

function applyScreenChanged(screen, data, state, loadMetrics) {
  const topics = parseChangedTopics(data);
  for (const resource of screen.resources) {
    if (resourceMatchesTopics(resource.topics, topics)) {
      scheduleScreenResourceRefresh(screen, resource, state, loadMetrics);
    }
  }
}

async function setupScreenStream(screen, state, loadMetrics) {
  const stats = state.tableStreams.screen;
  const label = `SSE экрана ${screen.index + 1}`;
  const stream = await openSse(
    screen.eventsUrl,
    { cookie: screen.player.cookie, 'x-forwarded-for': screen.player.ip },
    {
      label,
      onEvent(event, data) {
        if (event === 'ready') {
          stats.ready += 1;
          return;
        }
        if (event === 'changed') {
          stats.changed += 1;
          if (state.measuring && !state.stopped) {
            applyScreenChanged(screen, data, state, loadMetrics);
          }
          return;
        }
        if (event === 'ping') {
          stats.pings += 1;
          return;
        }
        if (event === 'gone') {
          stats.gone += 1;
          if (!state.stopped) {
            state.unexpected.push(new Error(`${label}: SSE gone`));
          }
        }
      },
      onClose() {
        stats.dropped += 1;
        if (!state.stopped) {
          state.unexpected.push(new Error(`${label}: SSE закрыт`));
        }
      },
    },
  );
  stats.opened += 1;
  state.tableStreamClosers.push(stream.close);
}

async function setupScreens(screens, state, setupMetrics, loadMetrics) {
  await mapLimit(screens, SCREEN_SETUP_CONCURRENCY, async (screen) => {
    for (const resource of screen.resources) {
      const response = requireSetup(
        await requestJson(setupMetrics, {
          kind: resource.kind,
          url: resource.url,
          cookie: screen.player.cookie,
          ip: screen.player.ip,
        }),
        `${resource.kind} стол ${screen.table.index + 1}`,
      );
      resource.etag = response.headers?.get('etag') ?? resource.etag;
    }
  });
  await mapLimit(screens, SCREEN_SETUP_CONCURRENCY, async (screen) => {
    await setupScreenStream(screen, state, loadMetrics);
  });
}

function startScreenSafety(state, loadMetrics, screens) {
  for (const screen of screens) {
    for (const resource of screen.resources) {
      startRepeating(
        state,
        {
          intervalMs: SAFETY_INTERVAL_MS,
          initialDelayMs: SAFETY_INTERVAL_MS,
        },
        async () => {
          if (!state.measuring) return;
          const response = await requestJson(loadMetrics, {
            kind: resource.kind,
            url: resource.url,
            cookie: screen.player.cookie,
            ip: screen.player.ip,
            ifNoneMatch: resource.etag,
          });
          if (response.status === 200) {
            resource.etag = response.headers?.get('etag') ?? resource.etag;
          }
        },
      );
    }
  }
}

function tvDisplayUrl(baseUrl, token) {
  return new URL(
    `/api/display/${encodeURIComponent(token)}`,
    baseUrl,
  ).toString();
}

function displayEventsUrl(baseUrl, token) {
  return new URL(
    `/api/display/${encodeURIComponent(token)}/events`,
    baseUrl,
  ).toString();
}

function scheduleTvRefresh(tv, state, loadMetrics) {
  if (state.stopped) return;
  if (tv.refreshing) {
    tv.pending = true;
    return;
  }
  tv.refreshing = true;
  state.background(async () => {
    try {
      do {
        tv.pending = false;
        const response = await requestJson(loadMetrics, {
          kind: 'tv.payload',
          url: tv.payloadUrl,
          ip: tv.ip,
          ifNoneMatch: tv.etag,
        });
        if (response.status === 200) {
          tv.etag = response.headers?.get('etag') ?? tv.etag;
        }
      } while (tv.pending && state.measuring && !state.stopped);
    } finally {
      tv.refreshing = false;
      if (tv.pending && state.measuring && !state.stopped) {
        scheduleTvRefresh(tv, state, loadMetrics);
      }
    }
  });
}

async function setupTv(table, baseUrl, state, setupMetrics, loadMetrics) {
  const tv = {
    table,
    ip: table.tvIp,
    token: table.displayToken,
    payloadUrl: tvDisplayUrl(baseUrl, table.displayToken),
    eventsUrl: displayEventsUrl(baseUrl, table.displayToken),
    etag: null,
    refreshing: false,
    pending: false,
    stream: null,
  };
  const initial = requireSetup(
    await requestJson(setupMetrics, {
      kind: 'tv.payload',
      url: tv.payloadUrl,
      ip: tv.ip,
    }),
    `ТВ стола ${table.index + 1}`,
  );
  tv.etag = initial.headers?.get('etag') ?? null;
  const label = `ТВ стола ${table.index + 1}`;
  tv.stream = await openSse(
    tv.eventsUrl,
    { 'x-forwarded-for': tv.ip },
    {
      label,
      onEvent(event) {
        if (event === 'ready') {
          state.tvReady += 1;
          return;
        }
        if (event === 'changed') {
          state.tvChanged += 1;
          if (state.measuring && !state.stopped) {
            scheduleTvRefresh(tv, state, loadMetrics);
          }
          return;
        }
        if (event === 'ping') {
          state.tvPings += 1;
          return;
        }
        if (event === 'gone') {
          state.tvGone += 1;
          if (!state.stopped) {
            state.unexpected.push(new Error(`${label}: SSE gone`));
          }
        }
      },
      onClose() {
        state.tvDropped += 1;
        if (!state.stopped) {
          state.unexpected.push(new Error(`${label}: SSE закрыт`));
        }
      },
    },
  );
  state.tvOpened += 1;
  state.tvs.push(tv);
  return tv;
}

function gmScenePaths(dataDir, gm) {
  const dir = path.join(dataDir, 'parties', gm.table.partyId);
  return {
    scene: path.join(dir, 'scenes', `${gm.sceneId}.json`),
    sceneBackup: path.join(dir, 'scenes', `${gm.sceneId}.json.bak`),
    party: path.join(dir, 'party.json'),
    partyBackup: path.join(dir, 'party.json.bak'),
  };
}

async function patchGmScene(state, loadMetrics, gm, dataDir) {
  const token = gm.tokens[0];
  if (!token) return;
  const nextX = token.x === 2 ? 2.25 : 2;
  const tokens = gm.tokens.map((item, index) =>
    index === 0 ? { ...item, x: nextX } : item,
  );
  const paths = gmScenePaths(dataDir, gm);
  const before = {
    scene: signature(paths.scene),
    sceneBackup: signature(paths.sceneBackup),
    party: signature(paths.party),
    partyBackup: signature(paths.partyBackup),
  };
  const response = await requestJson(loadMetrics, {
    kind: 'gm.patch',
    url: gm.sceneUrl,
    cookie: gm.account.cookie,
    ip: gm.account.ip,
    method: 'PATCH',
    ifMatch: `"${gm.rev}"`,
    // Профиль имитирует экран ведения; явный runtime-признак не обновляет
    // `.bak` сцены, и именно это сокращение write-работы здесь измеряется.
    extraHeaders: { 'x-dcs-scene-save': 'runtime' },
    body: {
      tokens,
      ...(gm.initiative === undefined ? {} : { initiative: gm.initiative }),
    },
  });
  const after = {
    scene: signature(paths.scene),
    sceneBackup: signature(paths.sceneBackup),
    party: signature(paths.party),
    partyBackup: signature(paths.partyBackup),
  };
  if (before.scene !== after.scene) state.writes.sceneWrites += 1;
  if (before.party !== after.party) state.writes.partyWrites += 1;
  if (before.sceneBackup !== after.sceneBackup) {
    state.writes.sceneBackupWrites += 1;
  }
  if (before.partyBackup !== after.partyBackup) {
    state.writes.partyBackupWrites += 1;
  }

  if (response.status === 200 && response.json?.scene) {
    state.writes.gmPatches += 1;
    gm.rev = response.json.scene.rev;
    gm.tokens = response.json.scene.tokens;
    gm.initiative = response.json.scene.initiative;
    return;
  }
  if (response.status === 409) {
    state.writes.conflicts += 1;
    const refreshed = await requestJson(loadMetrics, {
      kind: 'gm.scene',
      url: gm.sceneUrl,
      cookie: gm.account.cookie,
      ip: gm.account.ip,
    });
    if (refreshed.status === 200 && refreshed.json?.scene) {
      gm.rev = refreshed.json.scene.rev;
      gm.tokens = refreshed.json.scene.tokens;
      gm.initiative = refreshed.json.scene.initiative;
    }
    return;
  }
  if (response.status === 0) {
    state.unexpected.push(
      new Error(`GM стола ${gm.table.index + 1}: PATCH не ушёл`),
    );
  }
}

function startGmPatchLoop(state, loadMetrics, gm, dataDir) {
  state.background(async () => {
    while (!state.stopped) {
      await delay(RUN_AUTOSAVE_MS);
      if (state.stopped) return;
      await patchGmScene(state, loadMetrics, gm, dataDir);
    }
  });
}

async function setupGms({ fixture, baseUrl, mode, setupMetrics }) {
  if (mode !== 'active') return [];
  const tables = fixture.parties.slice(0, fixture.plan.activeTables);
  return mapLimit(tables, 4, async (table) => {
    const sceneUrl = new URL(
      `/api/parties/${encodeURIComponent(table.partyId)}/scenes/${encodeURIComponent(table.scene.id)}`,
      baseUrl,
    ).toString();
    const sceneResponse = requireSetup(
      await requestJson(setupMetrics, {
        kind: 'gm.scene',
        url: sceneUrl,
        cookie: table.gm.cookie,
        ip: table.gm.ip,
      }),
      `GM стола ${table.index + 1}: сцена`,
    );
    if (!sceneResponse.json?.scene?.tokens) {
      throw new Error(`GM стола ${table.index + 1}: сцена без токенов.`);
    }
    const statusUrl = new URL(
      `/api/parties/${encodeURIComponent(table.partyId)}/display`,
      baseUrl,
    ).toString();
    const eventsUrl = new URL(
      `/api/parties/${encodeURIComponent(table.partyId)}/events`,
      baseUrl,
    ).toString();
    requireSetup(
      await requestJson(setupMetrics, {
        kind: 'gm.status',
        url: statusUrl,
        cookie: table.gm.cookie,
        ip: table.gm.ip,
      }),
      `GM стола ${table.index + 1}: статус эфира`,
    );
    return {
      table,
      account: table.gm,
      sceneId: table.scene.id,
      sceneUrl,
      statusUrl,
      eventsUrl,
      statusRefreshing: false,
      statusPending: false,
      rev: sceneResponse.json?.scene?.rev,
      tokens: sceneResponse.json?.scene?.tokens ?? table.scene.tokens,
      initiative: sceneResponse.json?.scene?.initiative,
    };
  });
}

function scheduleGmStatusRefresh(gm, state, loadMetrics) {
  if (state.stopped) return;
  if (gm.statusRefreshing) {
    gm.statusPending = true;
    return;
  }
  gm.statusRefreshing = true;
  state.background(async () => {
    try {
      do {
        gm.statusPending = false;
        await requestJson(loadMetrics, {
          kind: 'gm.status',
          url: gm.statusUrl,
          cookie: gm.account.cookie,
          ip: gm.account.ip,
        });
      } while (gm.statusPending && state.measuring && !state.stopped);
    } finally {
      gm.statusRefreshing = false;
    }
  });
}

async function setupGmStream(gm, state, loadMetrics) {
  const stats = state.tableStreams.gm;
  const label = `SSE GM ${gm.table.index + 1}`;
  const stream = await openSse(
    gm.eventsUrl,
    { cookie: gm.account.cookie, 'x-forwarded-for': gm.account.ip },
    {
      label,
      onEvent(event, data) {
        if (event === 'ready') {
          stats.ready += 1;
          return;
        }
        if (event === 'changed') {
          stats.changed += 1;
          if (
            state.measuring &&
            !state.stopped &&
            resourceMatchesTopics(
              [LIVE_TOPICS.display],
              parseChangedTopics(data),
            )
          ) {
            scheduleGmStatusRefresh(gm, state, loadMetrics);
          }
          return;
        }
        if (event === 'ping') {
          stats.pings += 1;
          return;
        }
        if (event === 'gone') {
          stats.gone += 1;
          if (!state.stopped) {
            state.unexpected.push(new Error(`${label}: SSE gone`));
          }
        }
      },
      onClose() {
        stats.dropped += 1;
        if (!state.stopped) {
          state.unexpected.push(new Error(`${label}: SSE закрыт`));
        }
      },
    },
  );
  stats.opened += 1;
  state.tableStreamClosers.push(stream.close);
}

async function setupGmStreams(gms, state, loadMetrics) {
  await mapLimit(gms, 8, async (gm) => {
    await setupGmStream(gm, state, loadMetrics);
  });
}

function startGmStatusSafety(state, loadMetrics, gms) {
  for (const gm of gms) {
    startRepeating(
      state,
      { intervalMs: SAFETY_INTERVAL_MS, initialDelayMs: SAFETY_INTERVAL_MS },
      async () => {
        if (!state.measuring) return;
        await requestJson(loadMetrics, {
          kind: 'gm.status',
          url: gm.statusUrl,
          cookie: gm.account.cookie,
          ip: gm.account.ip,
        });
      },
    );
  }
}

function buildResult({
  fixture,
  mode,
  seconds,
  setupMetrics,
  loadMetrics,
  state,
  rss,
  setupMs,
  measuredMs,
  screens,
  gms,
}) {
  const average = measuredMs > 0 ? loadMetrics.total / (measuredMs / 1000) : 0;
  const loadKinds = loadMetrics.kindSummary();
  const setupKinds = setupMetrics.kindSummary();
  return {
    requests: { total: loadMetrics.total, average },
    latency: loadMetrics.latency(),
    throughput: { total: loadMetrics.bytes },
    errors: loadMetrics.errors,
    non2xx: loadMetrics.non2xx,
    timeouts: loadMetrics.timeouts,
    statusCodeStats: loadMetrics.statusCodeStats(),
    extra: {
      mode,
      profile: fixture.plan,
      timing: {
        setupMs: round(setupMs, 1),
        measuredMs: round(measuredMs, 1),
        requestedSeconds: seconds,
      },
      setup: {
        requests: setupMetrics.total,
        errors: setupMetrics.errors,
        non2xx: setupMetrics.non2xx,
        latencyMs: setupMetrics.latency(),
        byKind: setupKinds,
      },
      requests: {
        measured: loadMetrics.total,
        byKind: loadKinds,
      },
      clients: {
        screens: screens.length,
        screenTabs: state.screenTabs,
        gms: gms.length,
        tvs: fixture.parties.length,
        tvOpened: state.tvOpened,
        tvReady: state.tvReady,
        tvChangedEvents: state.tvChanged,
        tvPings: state.tvPings,
        tvGone: state.tvGone,
        tvDropped: state.tvDropped,
        tvPayloadGets: loadKinds['tv.payload']?.requests ?? 0,
        tvPayloadGetsInSetup: setupKinds['tv.payload']?.requests ?? 0,
        tableStreams: state.tableStreams,
      },
      writes: state.writes,
      rssKb: rss,
    },
  };
}

export function buildPartyScenarios({
  fixture,
  baseUrl,
  dataDir,
  serverPid,
  duration,
  onProgress = () => {},
}) {
  return PARTY_SCENARIOS.map((name) => ({
    name,
    run: (seconds = duration) =>
      runPartyScenario({
        fixture,
        baseUrl,
        dataDir,
        serverPid,
        mode: name === 'party-active' ? 'active' : 'idle',
        seconds,
        onProgress: (message) => onProgress(`${name}: ${message}`),
      }),
  }));
}

async function runPartyScenario({
  fixture,
  baseUrl,
  dataDir,
  serverPid,
  mode,
  seconds,
  onProgress,
}) {
  if (!Number.isInteger(seconds) || seconds < 1) {
    throw new Error('Длительность партийного сценария должна быть >= 1 с.');
  }
  const setupMetrics = new RequestMetrics();
  const loadMetrics = new RequestMetrics();
  const state = createRunState();
  const setupStartedAt = performance.now();
  let screens = [];
  let gms = [];
  let rssSampler = null;
  let rss = null;
  let setupMs = 0;
  let measuredMs = 0;
  let failure = null;
  let loadStartedAt = 0;

  try {
    screens = buildScreens({ fixture, baseUrl });
    state.screenTabs = {
      overview: screens.filter((screen) => screen.tab === 'overview').length,
      scenes: screens.filter((screen) => screen.tab === 'scenes').length,
    };
    await setupScreens(screens, state, setupMetrics, loadMetrics);
    gms = await setupGms({ fixture, baseUrl, mode, setupMetrics });
    await setupGmStreams(gms, state, loadMetrics);
    for (const table of fixture.parties) {
      await setupTv(table, baseUrl, state, setupMetrics, loadMetrics);
    }
    setupMs = performance.now() - setupStartedAt;
    onProgress(
      `клиенты готовы: ${state.tvReady} ТВ, ${screens.length} экранов, ${state.tableStreams.screen.opened} SSE экранов, ${state.tableStreams.gm.opened} SSE GM; замер ${seconds} с`,
    );
    rssSampler = startRssSampler(serverPid);
    state.measuring = true;
    loadStartedAt = performance.now();
    startScreenSafety(state, loadMetrics, screens);
    startGmStatusSafety(state, loadMetrics, gms);
    for (const gm of gms) {
      startGmPatchLoop(state, loadMetrics, gm, dataDir);
    }
    await delay(seconds * 1000);
    measuredMs = performance.now() - loadStartedAt;
    state.cleanup();
    await state.drain();
    rss = rssSampler?.stop() ?? null;
  } catch (error) {
    failure = error;
  } finally {
    state.cleanup();
    await state.drain();
    if (!rss && rssSampler) rss = rssSampler.stop();
  }

  if (failure) throw failure;
  if (state.unexpected.length > 0) {
    throw state.unexpected[0];
  }
  return buildResult({
    fixture,
    mode,
    seconds,
    setupMetrics,
    loadMetrics,
    state,
    rss,
    setupMs,
    measuredMs,
    screens,
    gms,
  });
}
