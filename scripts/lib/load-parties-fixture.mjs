/**
 * ─── LANDMARK: PARTY LOAD FIXTURE ───────────────────────────────────────────
 * Эталонный игровой профиль `test:load`: много столов, персонажей и сцен.
 * Данные создаются штатными HTTP-маршрутами во временном data-dir, поэтому
 * на диске лежат те же записи, что и после работы пользователя.
 *
 * Профиль одного стола: 2 игрока, по 4 листа у каждого (8 PC-грантов),
 * 30 сцен у мастера. Такой состав даёт 2 экрана (обзор и «Сцены») и 8
 * различных персонажей на ТВ, не раздувая сидинг сотнями аккаунтов на стол.
 * Все аккаунты и будущие SSE-клиенты получают разные X-Forwarded-For:
 * иначе лимиты по IP проверяли бы стенд, а не приложение.
 */
import crypto from 'node:crypto';

import { createSheet, httpRequest, registerOrLogin } from './perf-http.mjs';

const PLAYERS_PER_TABLE = 2;
const CHARACTERS_PER_PLAYER = 4;
const CHARACTERS_PER_TABLE = PLAYERS_PER_TABLE * CHARACTERS_PER_PLAYER;
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function requireInteger(value, label, minimum = 1) {
  if (!Number.isInteger(value) || value < minimum) {
    throw new Error(`${label} должен быть целым >= ${minimum}.`);
  }
}

/** План fixture: числа нужны и сидингу, и отчёту, и проверкам. */
export function partyFixturePlan({ tables, scenesPerTable, activeTables }) {
  requireInteger(tables, 'Число столов');
  requireInteger(scenesPerTable, 'Число сцен на стол');
  requireInteger(activeTables, 'Число активных столов');
  if (activeTables > tables) {
    throw new Error(
      `Активных столов (${activeTables}) больше, чем всего (${tables}).`,
    );
  }
  return {
    tables,
    scenesPerTable,
    activeTables,
    playersPerTable: PLAYERS_PER_TABLE,
    charactersPerPlayer: CHARACTERS_PER_PLAYER,
    charactersPerTable: CHARACTERS_PER_TABLE,
    screenClientsPerTable: PLAYERS_PER_TABLE,
    screens: {
      overview: tables,
      scenes: tables,
      total: tables * PLAYERS_PER_TABLE,
    },
    tvClients: tables,
    accounts: {
      gm: tables,
      players: tables * PLAYERS_PER_TABLE,
      total: tables * (PLAYERS_PER_TABLE + 1),
    },
    characters: tables * CHARACTERS_PER_TABLE,
    grants: tables * CHARACTERS_PER_TABLE,
    scenes: tables * scenesPerTable,
  };
}

/**
 * Один аккаунт имеет свой IP: регистрация, вход, столы и будущие
 * авторизованные SSE не должны упираться в лимит одного адреса. Диапазон
 * 10.0.0.0/8 заведомо не пересекается с внешними клиентами стенда.
 */
function accountIp(group, index) {
  return `10.${group}.${Math.floor(index / 254)}.${(index % 254) + 1}`;
}

function headersFor(account) {
  return { 'x-forwarded-for': account.ip };
}

function assertStatus(response, label, allowed = [200, 201]) {
  if (!allowed.includes(response.status)) {
    const detail = String(response.text ?? '')
      .replace(/\s+/g, ' ')
      .slice(0, 300);
    throw new Error(
      `${label}: HTTP ${response.status}${detail ? ` — ${detail}` : ''}`,
    );
  }
  return response;
}

async function api(
  baseUrl,
  pathname,
  { method = 'GET', account, body, ifMatch, allowed = [200, 201] } = {},
) {
  const headers = account ? headersFor(account) : {};
  if (ifMatch !== undefined) headers['if-match'] = ifMatch;
  const response = await httpRequest(baseUrl, pathname, {
    method,
    cookie: account?.cookie,
    headers,
    body,
  });
  return assertStatus(response, `${method} ${pathname}`, allowed);
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (true) {
        const index = next;
        next += 1;
        if (index >= items.length) return;
        results[index] = await worker(items[index], index);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

function tokenId(seed, index) {
  const digest = crypto
    .createHash('sha256')
    .update(`${seed}\u0000${index}`)
    .digest();
  let body = '';
  for (let position = 0; position < 10; position += 1) {
    body += CROCKFORD[digest[position] % CROCKFORD.length];
  }
  return `tk_${body}`;
}

/**
 * Токены первого (активного) кадра: 8 связанных PC плюс инициатива.
 * Координаты кратны 0.25 — этого требует валидатор новых значений сцены.
 */
export function buildPartyTokens(rosterEntries, { seed, grid }) {
  const characters = rosterEntries.filter((entry) => entry.kind === 'pc');
  if (characters.length !== CHARACTERS_PER_TABLE) {
    throw new Error(
      `В ростере ${characters.length} PC-грантов, ожидалось ${CHARACTERS_PER_TABLE}.`,
    );
  }
  const tokens = characters.map((entry, index) => ({
    id: tokenId(seed, index),
    kind: 'pc',
    memberId: entry.memberId,
    characterId: entry.characterId,
    label: String(entry.characterName ?? `PC ${index + 1}`).slice(0, 80),
    x: 2 + (index % 4) * 4,
    y: 2 + Math.floor(index / 4) * 3,
    size: 1,
    visible: true,
    showHp: true,
  }));
  for (const token of tokens) {
    if (token.x + token.size > grid.cols || token.y + token.size > grid.rows) {
      throw new Error('Токен не помещается в сетку сцены.');
    }
  }
  return {
    tokens,
    initiative: {
      enabled: true,
      round: 1,
      turnTokenId: tokens[0].id,
      entries: tokens.map((token, index) => ({
        tokenId: token.id,
        value: 20 - index,
      })),
    },
  };
}

async function registerAccount(baseUrl, account) {
  const { username, displayName, ip } = account;
  const headers = { 'x-forwarded-for': ip };
  const auth = await registerOrLogin(baseUrl, username, displayName, headers);
  if (!auth.uid || !auth.cookie) {
    throw new Error(`Аккаунт ${username} создан без uid/cookie.`);
  }
  return {
    ...account,
    uid: auth.uid,
    cookie: auth.cookie,
  };
}

async function setupTable(
  baseUrl,
  { tableIndex, prefix, gm, players, scenesPerTable },
) {
  const name = `${prefix} table ${tableIndex + 1}`;
  const created = await api(baseUrl, '/api/parties', {
    method: 'POST',
    account: gm,
    allowed: [201],
    body: {
      name,
      systemId: 'dnd5e',
      settings: {
        playersSeeRoster: true,
        playersSeeOtherCharacters: true,
      },
    },
  });
  const partyId = created.json?.party?.id;
  const inviteCode = created.json?.invite?.code;
  if (!partyId || !inviteCode) {
    throw new Error(`Стол ${name}: нет party.id или invite.code в ответе.`);
  }

  for (const player of players) {
    await api(baseUrl, `/api/parties/join`, {
      method: 'POST',
      account: player,
      body: { code: inviteCode },
    });
    player.characters = [];
    for (let index = 0; index < CHARACTERS_PER_PLAYER; index += 1) {
      player.characters.push(
        await createSheet(
          baseUrl,
          player.cookie,
          `${prefix} PC ${tableIndex + 1}.${player.slot + 1}.${index + 1}`,
          headersFor(player),
        ),
      );
    }
    await api(baseUrl, `/api/parties/${partyId}/grants`, {
      method: 'PUT',
      account: player,
      ifMatch: '*',
      body: {
        grants: player.characters.map((characterId) => ({ characterId })),
      },
    });
  }

  const roster = await api(baseUrl, `/api/parties/${partyId}/characters`, {
    account: gm,
  });

  const sceneIds = [];
  let firstScene = null;
  for (let index = 0; index < scenesPerTable; index += 1) {
    const sceneResponse = await api(baseUrl, `/api/parties/${partyId}/scenes`, {
      method: 'POST',
      account: gm,
      allowed: [201],
      body: { name: `${prefix} scene ${index + 1}` },
    });
    const scene = sceneResponse.json?.scene;
    if (!scene?.id) {
      throw new Error(`Стол ${partyId}: сцена без id.`);
    }
    sceneIds.push(scene.id);
    if (index === 0) firstScene = scene;
  }

  const sceneSeed = buildPartyTokens(roster.json?.characters ?? [], {
    seed: `${partyId}:${firstScene.id}`,
    grid: firstScene.grid,
  });
  const patched = await api(
    baseUrl,
    `/api/parties/${partyId}/scenes/${firstScene.id}`,
    {
      method: 'PATCH',
      account: gm,
      ifMatch: `"${firstScene.rev}"`,
      body: {
        tokens: sceneSeed.tokens,
        initiative: sceneSeed.initiative,
        visibleToPlayers: true,
      },
    },
  );
  const activeScene = patched.json?.scene;
  if (!activeScene?.id) {
    throw new Error(`Стол ${partyId}: PATCH активной сцены не вернул сцену.`);
  }

  const display = await api(baseUrl, `/api/parties/${partyId}/display`, {
    method: 'POST',
    account: gm,
    body: {},
  });
  if (!display.json?.token) {
    throw new Error(`Стол ${partyId}: ссылка на ТВ не выдана.`);
  }

  return {
    index: tableIndex,
    name,
    partyId,
    gm,
    players,
    sceneIds,
    scene: {
      id: activeScene.id,
      rev: activeScene.rev,
      tokens: activeScene.tokens,
      grid: activeScene.grid,
    },
    displayToken: display.json.token,
    tvIp: accountIp(53, tableIndex),
  };
}

/**
 * Создать все аккаунты, столы, листы, гранты, сцены и ссылки ТВ.
 * Сидинг идёт вне измеряемого окна; прогресс — через `onProgress`.
 */
export async function seedPartyFixture({
  baseUrl,
  tables,
  scenesPerTable,
  activeTables,
  prefix,
  onProgress = () => {},
}) {
  const plan = partyFixturePlan({ tables, scenesPerTable, activeTables });
  const gmPlan = Array.from({ length: tables }, (_, index) => ({
    role: 'gm',
    username: `${prefix}-g${index}@perf.test`,
    displayName: `${prefix} GM ${index + 1}`,
    ip: accountIp(51, index),
  }));
  const playerPlan = Array.from({ length: tables }, (_, tableIndex) =>
    Array.from({ length: PLAYERS_PER_TABLE }, (_, slot) => ({
      role: 'player',
      tableIndex,
      slot,
      username: `${prefix}-t${tableIndex}-p${slot}@perf.test`,
      displayName: `${prefix} Player ${tableIndex + 1}.${slot + 1}`,
      ip: accountIp(52, tableIndex * PLAYERS_PER_TABLE + slot),
    })),
  );

  const playerSlots = playerPlan.flat();
  const accountTotal = gmPlan.length + playerSlots.length;
  let registered = 0;
  const register = async (account) => {
    const created = await registerAccount(baseUrl, account);
    registered += 1;
    if (registered % 25 === 0) {
      onProgress(`аккаунты: ${registered}/${accountTotal}`);
    }
    return created;
  };
  const gmAccounts = await mapLimit(gmPlan, 8, register);
  const playerAccounts = await mapLimit(playerSlots, 8, register);
  const playerByTable = Array.from({ length: tables }, () => []);
  for (const player of playerAccounts) {
    playerByTable[player.tableIndex].push(player);
  }

  const parties = await mapLimit(
    gmAccounts.map((gm, tableIndex) => ({
      tableIndex,
      gm,
      players: playerByTable[tableIndex],
    })),
    8,
    async ({ tableIndex, gm, players }) => {
      const table = await setupTable(baseUrl, {
        tableIndex,
        prefix,
        gm,
        players,
        scenesPerTable,
      });
      if ((tableIndex + 1) % 5 === 0 || tableIndex === tables - 1) {
        onProgress(`таблицы: ${tableIndex + 1}/${tables}`);
      }
      return table;
    },
  );

  return { plan, parties };
}

/** Разбить список на ограниченное число одновременных задач. */
export { mapLimit };
