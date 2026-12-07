import { NextResponse } from 'next/server';

import { requireAdmin, requireAdminSudo } from '@/lib/admin-auth';
import type { AdminActionReason, AdminUserStatus } from '@/lib/admin-types';
import {
  createUserByAdmin,
  listUsersForAdmin,
  type AdminUsersSort,
} from '@/lib/admin-users';
import { jsonError } from '@/lib/api/respond';
import { isUserRole } from '@/lib/user-role';

const PAGE_SIZES = [25, 50, 100] as const;
const SORTS: readonly AdminUsersSort[] = [
  'user',
  'role',
  'status',
  'sheets',
  'created',
  'login',
];
const STATUSES: readonly (AdminUserStatus | 'all')[] = [
  'all',
  'active',
  'blocked',
  'deleted',
];

function parsePageSize(raw: string | null): number {
  const value = Number(raw);
  return (PAGE_SIZES as readonly number[]).includes(value) ? value : 25;
}

function createStatus(reason?: AdminActionReason): number {
  switch (reason) {
    case 'username_taken':
    case 'email_unavailable':
      return 409;
    case 'invalid_input':
      return 400;
    default:
      return 500;
  }
}

/**
 * ─── LANDMARK: /api/admin/users ────────────────────────────────────────────
 * GET — страница пользователей с фильтрами/сортировкой и глобальными
 * счётчиками; POST — создание аккаунта администратором. Доступ — только
 * активному админу; мутации дополнительно требуют sudo (см. admin-auth).
 */
export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const rawRole = url.searchParams.get('role') ?? '';
  const rawStatus = url.searchParams.get('status') ?? '';
  const rawSort = url.searchParams.get('sort') ?? 'created';
  const rawOrder = url.searchParams.get('order') ?? 'desc';

  if (rawRole && !isUserRole(rawRole)) {
    return jsonError(400, 'Unknown role.', 'bad_request');
  }
  if (rawStatus && !STATUSES.includes(rawStatus as AdminUserStatus | 'all')) {
    return jsonError(400, 'Unknown status.', 'bad_request');
  }
  if (!SORTS.includes(rawSort as AdminUsersSort)) {
    return jsonError(400, 'Unknown sort.', 'bad_request');
  }
  if (rawOrder !== 'asc' && rawOrder !== 'desc') {
    return jsonError(400, 'Unknown order.', 'bad_request');
  }

  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  const pageSize = parsePageSize(url.searchParams.get('pageSize'));
  const hasPaging =
    url.searchParams.has('page') || url.searchParams.has('pageSize');
  const { users, stats, total } = await listUsersForAdmin({
    ...(hasPaging ? { page, pageSize } : {}),
    q: url.searchParams.get('q') ?? '',
    role: rawRole ? (rawRole as 'user' | 'tester' | 'admin') : '',
    status: rawStatus as AdminUserStatus | 'all' | '',
    sort: rawSort as AdminUsersSort,
    order: rawOrder,
  });

  return NextResponse.json({
    success: true,
    users,
    stats,
    total,
    ...(hasPaging ? { page, pageSize } : {}),
  });
}

export async function POST(request: Request) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, 'Invalid or empty JSON body.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonError(400, 'Invalid or empty JSON body.');
  }

  const record = body as Record<string, unknown>;
  if (
    typeof record.username !== 'string' ||
    typeof record.password !== 'string'
  ) {
    return jsonError(
      400,
      'Username and password are required.',
      'invalid_input',
    );
  }
  if (typeof record.recoveryPhrase !== 'string') {
    return jsonError(400, 'Recovery phrase is required.', 'invalid_input');
  }

  const result = await createUserByAdmin({
    username: record.username,
    password: record.password,
    displayName:
      typeof record.displayName === 'string' ? record.displayName : undefined,
    recoveryPhrase: record.recoveryPhrase,
    role: record.role,
    mustChangePassword: record.mustChangePassword,
  });

  if (!result.success) {
    return NextResponse.json(result, { status: createStatus(result.reason) });
  }
  return NextResponse.json(result);
}
