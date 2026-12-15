/**
 * Аргументы `next start` для scripts/start.mjs.
 *
 * `next start` не читает HOSTNAME (в отличие от standalone server.js), поэтому
 * bind в чекауте задаёт только `-H`. Явный флаг пользователя не перетираем, а
 * HOSTNAME учитываем, только если это IP или localhost: в контейнере HOSTNAME —
 * id контейнера, и bind на него падал бы. В LAN без явного HOSTNAME слушаем
 * 0.0.0.0, чтобы клиенты в сети могли подключиться.
 */
import { isIP } from 'node:net';

function hasHostFlag(args) {
  return args.some(
    (arg) =>
      arg === '--hostname' ||
      arg.startsWith('--hostname=') ||
      // -H, -H=host и слитная запись -Hhost: все задают хост явно.
      arg.startsWith('-H'),
  );
}

/** HOSTNAME годится для bind, только если это IP или localhost. */
function bindableHostname(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) return null;
  return trimmed === 'localhost' || isIP(trimmed) !== 0 ? trimmed : null;
}

/**
 * Вернуть новые аргументы `next start`: копию `args`, дополненную `-H`, если
 * хост не задан явно. Входной массив не мутируется.
 *
 * @param {readonly string[]} [args]
 * @param {Record<string, string | undefined>} [env]
 * @returns {string[]}
 */
export function resolveNextStartArgs(args = [], env = {}) {
  const nextArgs = [...args];
  if (hasHostFlag(nextArgs)) return nextArgs;

  const hostname = bindableHostname(env.HOSTNAME);
  if (env.DCS_LAN === '1') {
    return [...nextArgs, '-H', hostname ?? '0.0.0.0'];
  }
  if (hostname) {
    return [...nextArgs, '-H', hostname];
  }
  // Без HOSTNAME/с контейнерным id ничего не добавляем: сохраняется текущее
  // поведение next start (0.0.0.0), и контейнерный HOSTNAME не ломает bind.
  return nextArgs;
}
