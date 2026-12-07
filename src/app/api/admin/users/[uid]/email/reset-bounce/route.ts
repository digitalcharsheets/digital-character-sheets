import { NextResponse } from 'next/server';

import { requireAdminSudo } from '@/lib/admin-auth';
import { jsonError } from '@/lib/api/respond';
import { withDataLock } from '@/lib/data-lock';
import { normalizeEmail } from '@/lib/mail/address';
import { getStoredUser } from '@/lib/server-auth';
import { writeStoredUser } from '@/lib/user-schema';

/** Сбросить статус `bounced` после смены/починки адреса (только админ). */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ uid: string }> },
) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  const { uid } = await params;
  const result = await withDataLock(async () => {
    const user = await getStoredUser(uid);
    if (!user) return { ok: false as const, status: 404 };
    if (!normalizeEmail(user.contactEmail)) {
      return { ok: false as const, status: 400 };
    }
    await writeStoredUser(uid, {
      ...user,
      contactEmailStatus: 'ok',
      updatedAt: new Date().toISOString(),
    });
    return { ok: true as const };
  });

  if (!result.ok) {
    return jsonError(
      result.status,
      result.status === 404
        ? 'User not found.'
        : 'Account has no email address.',
      result.status === 404 ? 'not_found' : 'no_email',
    );
  }
  return NextResponse.json({ success: true });
}
