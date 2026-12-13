import { NextResponse } from 'next/server';

import { unauthorized } from '@/lib/api/respond';
import { getStoredUser, toLocalUser } from '@/lib/identity';
import { getSessionUid } from '@/lib/session';

/**
 * ─── LANDMARK: CURRENT SESSION ──────────────────────────────────────────────
 * GET /api/auth/session — актуальный снимок профиля по httpOnly-cookie.
 *
 * Зачем отдельный роут: клиент держит только localStorage-снимок, который
 * устаревает после смены роли/логина/блокировки. При загрузке приложение
 * сверяется с сервером и:
 *   • получает актуальную роль (пункт «Админка» появляется без перелогина);
 *   • узнаёт, что аккаунт заблокирован (сессия уже невалидна → 401);
 *   • обновляет displayName/username после правки в админке.
 *
 * 401 — сессии нет, профиль удалён или аккаунт заблокирован. Клиент в этом
 * случае стирает локальный снимок и считает пользователя гостем.
 */
export async function GET(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const stored = await getStoredUser(uid);
  if (!stored) return unauthorized();

  return NextResponse.json({ success: true, user: toLocalUser(stored) });
}
