import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import {
  getPartyDisplayStatus,
  issuePartyDisplay,
  PartyDisplayError,
  revokePartyDisplay,
} from '@/lib/parties/display';
import { withPartyContext, type PartyRouteContext } from '@/lib/parties/http';
import { MAX_PARTY_BODY_BYTES } from '@/lib/parties/limits';
import { readJsonObject } from '@/lib/security/payload';

/**
 * ─── LANDMARK: /api/parties/[id]/display ──────────────────────────────────
 * Управление read-only ссылкой экрана игроков. Все методы — только мастер.
 *
 * `POST` выпускает новую ссылку или перевыпускает существующую и возвращает
 * токен один раз; `DELETE` отзывает (идемпотентно); `GET` отдаёт состояние
 * без токена — восстановить его нельзя, только перевыпустить. Архивный стол
 * читает состояние, но не выпускает и не отзывает ссылку.
 */

function displayFailure(error: unknown): NextResponse | null {
  if (error instanceof PartyDisplayError) {
    return jsonError(error.status, error.message, error.reason);
  }
  return null;
}

async function runDisplayAction(
  request: Request,
  params: Promise<{ id: string }>,
  action: (context: PartyRouteContext) => Promise<NextResponse>,
): Promise<Response> {
  return withPartyContext(request, params, async (context) => {
    try {
      return await action(context);
    } catch (error) {
      const response = displayFailure(error);
      if (response) return response;
      throw error;
    }
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return runDisplayAction(request, params, async ({ party, uid }) => {
    const status = await getPartyDisplayStatus(party, uid);
    return NextResponse.json(
      { success: true, display: status },
      { headers: NO_STORE },
    );
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return runDisplayAction(request, params, async ({ party, uid }) => {
    const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES, {
      allowEmpty: true,
    });
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }
    const issued = await issuePartyDisplay(party, uid, parsed.body);
    return NextResponse.json(
      {
        success: true,
        token: issued.token,
        path: issued.path,
        createdAt: issued.createdAt,
        expiresAt: issued.expiresAt,
      },
      { headers: NO_STORE },
    );
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return runDisplayAction(request, params, async ({ party, uid }) => {
    await revokePartyDisplay(party, uid);
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  });
}
