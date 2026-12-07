import { NextResponse } from 'next/server';

import { requireAdminSudo } from '@/lib/admin-auth';
import type { AdminActionReason } from '@/lib/admin-types';
import { restoreUserByAdmin } from '@/lib/admin-users';
import { jsonError } from '@/lib/api/respond';

function statusForReason(reason?: AdminActionReason): number {
  switch (reason) {
    case 'not_found':
    case 'trash_expired':
      return 404;
    case 'username_taken':
    case 'email_unavailable':
      return 409;
    case 'self':
    case 'invalid_input':
      return 400;
    default:
      return 500;
  }
}

/**
 * ─── LANDMARK: POST /api/admin/users/[uid]/restore ────────────────────────
 * Возврат удалённого аккаунта из корзины. Пока каталог в корзине, логин и
 * подтверждённый email зарезервированы, поэтому конфликт возможен только при
 * повреждённых индексах; в этом случае отвечаем 409 и корзину не трогаем.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ uid: string }> },
) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  const { uid } = await params;
  if (!uid) return jsonError(400, 'User id is required.', 'invalid_input');

  const result = await restoreUserByAdmin(uid);
  if (!result.success) {
    return NextResponse.json(result, {
      status: statusForReason(result.reason),
    });
  }
  return NextResponse.json(result);
}
