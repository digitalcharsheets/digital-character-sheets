import { NextResponse } from 'next/server';

import { getMailRuntimeConfig } from '@/lib/mail/config';

/**
 * Публичный статус канала: нужен странице входа, чтобы не показывать
 * «Забыли пароль?» при выключенной почте. Никаких адресов и конфигурации —
 * только два флага.
 */
export async function GET() {
  const mail = getMailRuntimeConfig();
  return NextResponse.json({
    success: true,
    enabled: mail.enabled,
    available: mail.available,
  });
}
