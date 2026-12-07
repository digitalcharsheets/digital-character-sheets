import { NextResponse } from 'next/server';

import { requireAdminSudo } from '@/lib/admin-auth';
import { jsonError } from '@/lib/api/respond';
import { readAuthJson } from '@/lib/security/payload';
import {
  readSiteSettings,
  resetSiteSettingsCache,
  writeSiteSettings,
} from '@/lib/site-settings';

/** Пауза очереди: worker не берёт новые письма, уже взятые досылает. */
export async function POST(request: Request) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const { paused } = parsedBody.body as { paused?: unknown };
  if (typeof paused !== 'boolean') {
    return jsonError(400, 'Paused must be a boolean.', 'invalid_input');
  }

  const settings = await readSiteSettings();
  await writeSiteSettings({ ...settings, mail: { paused } });
  resetSiteSettingsCache();
  return NextResponse.json({ success: true, paused });
}
