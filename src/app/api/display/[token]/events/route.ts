import { handleDisplayEventStream } from '@/lib/display';

/**
 * ─── LANDMARK: PUBLIC DISPLAY EVENT STREAM ────────────────────────────────
 * Тонкий route-адаптер SSE-потока экрана игроков. Вся проверка ссылки,
 * лимиты, heartbeat и очистка живут в display-системе; маршрут только
 * передаёт `params` и остаётся динамическим, чтобы поток не кэшировался.
 */

export const dynamic = 'force-dynamic';

export function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  return handleDisplayEventStream(request, params);
}
