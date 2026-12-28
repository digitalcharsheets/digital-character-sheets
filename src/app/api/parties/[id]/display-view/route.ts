import { NextResponse } from 'next/server';

import { jsonError, NO_STORE } from '@/lib/api/respond';
import {
  getDisplayViewOverride,
  isDisplayViewMode,
  setDisplayViewOverride,
} from '@/lib/display';
import { publishChange } from '@/lib/events';
import {
  MAX_PARTY_BODY_BYTES,
  withPartyContext,
  type PartyRouteContext,
} from '@/lib/parties';
import { readJsonObject } from '@/lib/security/payload';

/**
 * ─── LANDMARK: /api/parties/[id]/display-view ─────────────────────────────
 * Переопределение вида ТВ на сессию ведения. Только ГМ; архивный стол
 * read-only. Значение живёт в памяти процесса (не в данных стола), ТВ
 * получает его через `view` в payload опросом. `PUT {view: null}` возвращает
 * управление самому ТВ.
 */
function gmGuard(context: PartyRouteContext): NextResponse | null {
  if (context.party.ownerUid !== context.uid) {
    return jsonError(403, 'Only the GM can do this.', 'gm_required');
  }
  if (context.party.archivedAt) {
    return jsonError(403, 'An archived party is read-only.', 'party_archived');
  }
  return null;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async (context) => {
    const forbidden = gmGuard(context);
    if (forbidden) return forbidden;
    return NextResponse.json(
      {
        success: true,
        view: getDisplayViewOverride(context.party.id),
      },
      { headers: NO_STORE },
    );
  });
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withPartyContext(request, params, async (context) => {
    const forbidden = gmGuard(context);
    if (forbidden) return forbidden;
    const parsed = await readJsonObject(request, MAX_PARTY_BODY_BYTES);
    if (!parsed.ok) {
      return jsonError(parsed.status, parsed.error, parsed.reason);
    }
    if (!('view' in parsed.body)) {
      return jsonError(400, 'view is required.', 'invalid_payload');
    }
    const raw = parsed.body.view;
    if (raw !== null && !isDisplayViewMode(raw)) {
      return jsonError(
        400,
        'view must be flat, skew, diorama or null.',
        'invalid_payload',
      );
    }
    const before = getDisplayViewOverride(context.party.id);
    const view = setDisplayViewOverride(
      context.party.id,
      raw === null ? null : raw,
    );
    if (view !== before) {
      publishChange({
        type: 'party',
        partyId: context.party.id,
        topics: [],
      });
    }
    return NextResponse.json({ success: true, view }, { headers: NO_STORE });
  });
}
