'use strict';

/**
 * Preload для `next start`: Next не вешает SIGTERM сам, поэтому перехватываем
 * HTTP-сервер при создании и закрываем его до выхода. Загружается через
 * `node --require`, а не через NODE_OPTIONS: путь не ломается пробелами.
 */
const http = require('node:http');

let server = null;
let shuttingDown = false;
const originalCreateServer = http.createServer;

http.createServer = function createServer(...args) {
  server = originalCreateServer.apply(this, args);
  return server;
};

function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  // Поле события называется signal, чтобы формат лога не разъезжался с
  // прямыми запусками; для IPC там будет 'ipc' или 'ipc-disconnect'.
  const signal = reason;
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      severity: 'info',
      event: 'shutdown.start',
      signal,
    }),
  );

  if (!server || typeof server.close !== 'function') {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        severity: 'error',
        event: 'shutdown.no_server',
        signal,
      }),
    );
    process.exit(1);
  }

  server.close(() => {
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        severity: 'info',
        event: 'shutdown.done',
        signal,
      }),
    );
    process.exit(0);
  });
  if (typeof server.closeIdleConnections === 'function') {
    server.closeIdleConnections();
  }
  setTimeout(() => {
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        severity: 'error',
        event: 'shutdown.timeout',
        signal,
      }),
    );
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
// Node IPC от обёртки/лаунчера: на Windows SIGTERM не доставляется, поэтому
// штатная остановка идёт командой; обрыв канала означает смерть родителя.
process.on('message', (message) => {
  if (message && message.type === 'shutdown') shutdown('ipc');
});
process.on('disconnect', () => shutdown('ipc-disconnect'));
