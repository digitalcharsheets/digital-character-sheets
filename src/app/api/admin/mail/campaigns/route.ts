import { NextResponse } from 'next/server';

import { requireAdminSudo } from '@/lib/admin-auth';
import { mailChannelError } from '@/lib/api/mail';
import { jsonError } from '@/lib/api/respond';
import { sendServiceCampaign } from '@/lib/mail/campaign';
import { getMailRuntimeConfig } from '@/lib/mail/config';
import { readAuthJson } from '@/lib/security/payload';

/** Отправить сервисную рассылку подтверждённым адресам (сейчас, без расписания). */
export async function POST(request: Request) {
  const auth = await requireAdminSudo(request);
  if (!auth.ok) return auth.response;

  const mail = getMailRuntimeConfig();
  const mailError = mailChannelError(mail);
  if (mailError) return mailError;

  const parsedBody = await readAuthJson(request);
  if (!parsedBody.ok) {
    return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
  }
  const body = parsedBody.body as Record<string, unknown>;
  const { subjectEn, subjectRu, textEn, textRu } = body;
  if (
    typeof subjectEn !== 'string' ||
    typeof subjectRu !== 'string' ||
    typeof textEn !== 'string' ||
    typeof textRu !== 'string'
  ) {
    return jsonError(400, 'Campaign fields are required.', 'invalid_input');
  }

  try {
    const result = await sendServiceCampaign({
      subjectEn,
      subjectRu,
      textEn,
      textRu,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'Invalid campaign content.'
    ) {
      return jsonError(400, 'Campaign fields are invalid.', 'invalid_input');
    }
    console.error(
      '[dcs] mail: рассылка не поставлена —',
      error instanceof Error ? error.message : error,
    );
    return jsonError(500, 'An unexpected error occurred.');
  }
}
