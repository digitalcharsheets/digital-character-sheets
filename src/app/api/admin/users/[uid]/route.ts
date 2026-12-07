import { NextResponse } from 'next/server';

import { requireAdminSudo } from '@/lib/admin-auth';
import type {
  AdminActionReason,
  AdminUserUpdatePatch,
} from '@/lib/admin-types';
import { deleteUserByAdmin, updateUserByAdmin } from '@/lib/admin-users';
import { jsonError } from '@/lib/api/respond';
import { getInstanceConfig } from '@/lib/config';
import { normalizeLogin } from '@/lib/ids';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { mailLocale } from '@/lib/mail/locale';
import { notifyLoginChange } from '@/lib/mail/notify-user';
import { notifySecurityEvent } from '@/lib/mail/security-notify';
import { getStoredUser } from '@/lib/server-auth';

/**
 * ─── LANDMARK: PATCH/DELETE /api/admin/users/[uid] ──────────────────────────
 * PATCH — правка чужого профиля: displayName, username, password, role,
 * isBlocked. Пустой password = «не менять». Пароль сюда приходит открытым
 * текстом по HTTPS (как и при обычном входе) и сразу превращается в sha256.
 *
 * DELETE — удаление чужого аккаунта вместе с каталогом листов. Себя удалить
 * нельзя (для этого есть /settings), последнего активного админа — тоже.
 *
 * Статусы: 400 — невалидные поля/своя роль/блокировка; 401 — нет сессии;
 * 403 — не админ; 404 — пользователь не найден; 409 — логин занят или это
 * последний админ; 500 — ошибка записи.
 */
function statusForReason(reason?: AdminActionReason): number {
  switch (reason) {
    case 'not_found':
      return 404;
    case 'username_taken':
    case 'last_admin':
      return 409;
    case 'self':
    case 'invalid_input':
      return 400;
    default:
      return 500;
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ uid: string }> },
) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  const { uid } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, 'Invalid or empty JSON body.');
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonError(400, 'Invalid or empty JSON body.');
  }

  const patch = body as AdminUserUpdatePatch;
  const before = await getStoredUser(uid);
  const result = await updateUserByAdmin(auth.uid, uid, patch);
  if (!result.success) {
    return NextResponse.json(result, {
      status: statusForReason(result.reason),
    });
  }

  const after = await getStoredUser(uid);
  const mail = getMailRuntimeConfig();
  if (before && after) {
    const loginChanged =
      normalizeLogin(after.username) !== normalizeLogin(before.username);
    if (loginChanged) {
      await notifyLoginChange(request, before, after);
    }

    if (mail.enabled && mail.available) {
      const locale = mailLocale(request, after);
      const publicName = getInstanceConfig().instance.publicName;
      if (typeof patch.password === 'string' && patch.password.trim() !== '') {
        await notifySecurityEvent({
          uid,
          user: after,
          event: 'password_changed',
          locale,
          publicName,
        });
      }

      if (
        patch.isBlocked !== undefined &&
        before.isBlocked !== after.isBlocked
      ) {
        await notifySecurityEvent({
          uid,
          user: after,
          event: after.isBlocked ? 'account_blocked' : 'account_unblocked',
          locale,
          publicName,
          ...(after.isBlocked ? { recipientKind: 'contact' as const } : {}),
        });
      }
    }
  }

  return NextResponse.json({ success: true, user: result.user });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ uid: string }> },
) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  const { uid } = await params;
  const result = await deleteUserByAdmin(auth.uid, uid);
  if (!result.success) {
    return NextResponse.json(result, {
      status: statusForReason(result.reason),
    });
  }

  return NextResponse.json({ success: true });
}
