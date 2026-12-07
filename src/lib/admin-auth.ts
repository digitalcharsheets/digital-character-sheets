import { NextResponse } from 'next/server';

import { sudoFailureResponse } from './api/sudo';
import { requireSudo } from './security/require-sudo';
import { getActiveSession, getSessionUid } from './session';
import { readStoredUser } from './user-schema';

/**
 * ─── LANDMARK: ADMIN AUTHORIZATION ─────────────────────────────────────────
 * Проверка «пускать ли в /api/admin/*». Роль берётся из `user.json`, а не из
 * тела запроса и не из localStorage — клиентский снимок профиля можно
 * подменить, серверный файл нет.
 *
 * Ответы:
 *   401 — нет/просрочена сессия или аккаунт удалён/заблокирован;
 *   403 — сессия валидна, но роль не `admin`.
 *
 * Разные статусы важны клиенту: 401 отправляет на /login, 403 — на главную.
 */
export type AdminAuthResult =
  { ok: true; uid: string } | { ok: false; response: NextResponse };

export async function requireAdmin(request: Request): Promise<AdminAuthResult> {
  const uid = await getSessionUid(request);
  if (!uid) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Unauthorized.', reason: 'unauthorized' },
        { status: 401 },
      ),
    };
  }

  const user = await readStoredUser(uid);
  if (!user || user.isBlocked || user.role !== 'admin') {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Forbidden.', reason: 'forbidden' },
        { status: 403 },
      ),
    };
  }

  return { ok: true, uid };
}

/**
 * ─── LANDMARK: ADMIN SUDO GATE ──────────────────────────────────────────────
 * Мутации админки требуют не только роль, но и действующее 10-минутное окно
 * подтверждения. Пароль из тела здесь не принимается: клиент идёт через
 * `sudoFetch`, получает `403 sudo_required`, открывает общий диалог и
 * повторяет запрос с httpOnly-cookie.
 *
 * Чтение (`GET`) остаётся на `requireAdmin`: просмотр не должен требовать
 * повторного ввода пароля.
 */
export async function requireAdminSudo(
  request: Request,
): Promise<AdminAuthResult> {
  const session = await getActiveSession(request);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Unauthorized.', reason: 'unauthorized' },
        { status: 401 },
      ),
    };
  }

  const user = await readStoredUser(session.uid);
  if (!user || user.isBlocked || user.role !== 'admin') {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'Forbidden.', reason: 'forbidden' },
        { status: 403 },
      ),
    };
  }

  const guard = await requireSudo(request, session);
  if (!guard.ok) {
    return { ok: false, response: sudoFailureResponse(guard) };
  }
  return { ok: true, uid: session.uid };
}
