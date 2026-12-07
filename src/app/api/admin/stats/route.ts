import { NextResponse } from 'next/server';

import { requireAdmin } from '@/lib/admin-auth';
import { getAdminOverview } from '@/lib/admin-stats';

/**
 * ─── LANDMARK: GET /api/admin/stats ────────────────────────────────────────
 * Агрегаты обзора: счётчики, входы за 24 ч/7 дн, живые сессии, нагрузка.
 * Только admin; персональных данных в ответе нет.
 */
export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  const overview = await getAdminOverview();
  return NextResponse.json(
    { success: true, ...overview },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
