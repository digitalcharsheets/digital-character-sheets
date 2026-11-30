import { NextResponse } from 'next/server';

import { requireAdmin } from '@/lib/admin-auth';
import { countMailAudience } from '@/lib/mail/campaign';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { countMailQueue, readMailState } from '@/lib/mail/outbox';
import { readSiteSettings } from '@/lib/site-settings';

/**
 * ─── LANDMARK: ADMIN MAIL STATUS ────────────────────────────────────────────
 * Состояние канала для /admin/mail: включён/настроен/пауза, счётчики
 * очереди, размер аудитории и последняя ошибка. Паролей и адресов нет.
 */
export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  const mail = getMailRuntimeConfig();
  const settings = await readSiteSettings();
  const [queue, audience, state] = await Promise.all([
    countMailQueue(),
    countMailAudience(),
    readMailState(),
  ]);

  return NextResponse.json({
    success: true,
    enabled: mail.enabled,
    available: mail.available,
    reason: mail.reason ?? null,
    paused: settings.mail?.paused ?? false,
    queue,
    audience,
    lastError: state.lastError,
  });
}
