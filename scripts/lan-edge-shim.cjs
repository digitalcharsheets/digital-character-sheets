'use strict';

/**
 * Preload для LAN-режима: в локальном edge прокси нет, поэтому IP клиента
 * берётся из сокета, а не из заголовков, которые клиент может подделать.
 *
 * Шим перехватывает `http.createServer` и оборачивает request-listener:
 * `x-real-ip` перезаписывается адресом сокета, `x-forwarded-for` удаляется.
 * В proxy-режиме (и без DCS_* env) модуль ничего не патчит: за прокси
 * заголовки по-прежнему формирует nginx. Загружается через `node --require`
 * (scripts/start.mjs и start.js релиза), поэтому http патчится до Next.
 */
const http = require('node:http');

const PATCHED = Symbol.for('dcs.lanEdgeShim');

/**
 * Адрес сокета без IPv4-mapped префикса и зоны интерфейса:
 * `::ffff:127.0.0.1%lo` → `127.0.0.1`. Пустая строка — адреса нет.
 */
function normalizeRemoteAddress(address) {
  if (typeof address !== 'string') return '';
  const withoutZone = address.split('%')[0].trim();
  if (!withoutZone) return '';
  return withoutZone.startsWith('::ffff:')
    ? withoutZone.slice('::ffff:'.length)
    : withoutZone;
}

/**
 * Эффективный режим edge: явный DCS_EDGE важнее DCS_LAN, как в
 * resolveEdgeMode из src/lib/env.ts. Резолвер здесь свой, потому что preload
 * выполняется до приложения и не умеет импортировать TS/алиасы.
 */
function isLocalEdge(env) {
  if (env.DCS_EDGE === 'local') return true;
  if (env.DCS_EDGE === 'proxy') return false;
  return env.DCS_LAN === '1';
}

function wrapListener(listener) {
  return function lanEdgeListener(req, res) {
    const address = normalizeRemoteAddress(req?.socket?.remoteAddress);
    if (req?.headers) {
      if (address) {
        req.headers['x-real-ip'] = address;
      } else {
        // Адреса нет (нестандартный сокет): клиентский x-real-ip тоже не
        // доверяем, иначе он снова выбрал бы себе бакет.
        delete req.headers['x-real-ip'];
      }
      delete req.headers['x-forwarded-for'];
    }
    return listener.call(this, req, res);
  };
}

function patchHttpCreateServer() {
  const originalCreateServer = http.createServer;
  http.createServer = function createServer(...args) {
    // Node принимает (listener) и (options, listener); function ищем в любом
    // месте списка, чтобы не потерять options и не сломать сигнатуру.
    const listenerIndex = args.findIndex((arg) => typeof arg === 'function');
    const wrappedArgs = args.slice();
    if (listenerIndex !== -1) {
      wrappedArgs[listenerIndex] = wrapListener(args[listenerIndex]);
    }
    return originalCreateServer.apply(this, wrappedArgs);
  };
}

// Флаг на globalThis: повторный require (копия/другой путь, очищенный
// require.cache) не должен оборачивать listener дважды.
if (isLocalEdge(process.env) && !globalThis[PATCHED]) {
  globalThis[PATCHED] = true;
  patchHttpCreateServer();
}

module.exports = { normalizeRemoteAddress, isLocalEdge };
