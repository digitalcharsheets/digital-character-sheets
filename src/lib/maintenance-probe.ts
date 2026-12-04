/**
 * ─── LANDMARK: MAINTENANCE PROBE ───────────────────────────────────────────
 * Проба `/api/health` для экрана обслуживания. Отдельный эндпоинт не нужен:
 * во время режима прокси отвечает на него `503` с `reason: "maintenance"`,
 * после выключения — `200`. `reason` отличает обслуживание от сломанного
 * data-dir: во втором случае это `degraded`, и редирект на главную был бы
 * ошибкой (сайт всё равно не работает).
 *
 * Чистая функция без fetch: ответ — внешние данные, поэтому статус и тело
 * проверяются вместе.
 */

export type MaintenanceProbe =
  'ready' | 'maintenance' | 'degraded' | 'unreachable';

export function readMaintenanceProbe(
  status: number,
  body: unknown,
): MaintenanceProbe {
  if (status === 200) {
    if (
      body &&
      typeof body === 'object' &&
      (body as Record<string, unknown>).status === 'ok'
    ) {
      return 'ready';
    }
    // 200 с неожиданным телом: сервер жив, но сказать «готов» нельзя.
    return 'unreachable';
  }

  if (status === 503) {
    const reason =
      body && typeof body === 'object'
        ? (body as Record<string, unknown>).reason
        : undefined;
    return reason === 'maintenance' ? 'maintenance' : 'degraded';
  }

  // 5xx, 404, редирект на login — пробовать дальше бессмысленно до следующего
  // тика; «не удалось проверить», но не «готово».
  return 'unreachable';
}
