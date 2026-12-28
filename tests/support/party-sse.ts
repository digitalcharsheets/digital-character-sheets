import { GET as partyEventsGet } from '@/app/api/parties/[id]/events/route';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import { cookieFor } from './character-flows';
import { removeDir } from './data-dir';
import { expectDisplayReady, SseProbe } from './display-sse';
import { createPartyWithDisplayGrants } from './party-display-grants';
import { paramsFor, partyUrl } from './party-http';

/**
 * ─── LANDMARK: PARTY SSE TEST HARNESS ──────────────────────────────────────
 * Поток стола проверяется через тот же route handler, что и в приложении:
 * сессия из cookie, параметры App Router и общий разбор SSE. Поддержка
 * считает открытые потоки и закрывает их в cleanup, чтобы тесты могли
 * проверять отсутствие соединений, слушателей и таймеров.
 */
type PartyRole = 'gm' | 'playerA' | 'playerB';

export interface PartySseOpened {
  response: Response;
  probe: SseProbe | null;
  controller: AbortController;
  close: () => Promise<void>;
}

export async function openPartySse(options: {
  cookie?: string;
  partyId: string;
  ip?: string;
}): Promise<PartySseOpened> {
  const controller = new AbortController();
  const headers: Record<string, string> = {
    'x-real-ip': options.ip ?? '203.0.113.10',
    'x-forwarded-for': options.ip ?? '203.0.113.10',
  };
  if (options.cookie) headers.cookie = options.cookie;
  const request = new Request(partyUrl(options.partyId, '/events'), {
    headers,
    signal: controller.signal,
  });
  const response = await partyEventsGet(request, paramsFor(options.partyId));
  const isEventStream =
    response.headers.get('content-type')?.includes('text/event-stream') ??
    false;
  const probe =
    isEventStream && response.body ? new SseProbe(response.body) : null;
  return {
    response,
    probe,
    controller,
    close: async () => {
      if (probe) await probe.cancel();
      else await response.body?.cancel().catch(() => undefined);
      controller.abort();
    },
  };
}

export async function setupPartySse(prefix: string, dataDir: string) {
  const setup = await createPartyWithDisplayGrants(prefix);
  resetAuthRateLimits();
  const opened: PartySseOpened[] = [];
  let ipCounter = 1;
  const cookies: Record<PartyRole, string> = {
    gm: cookieFor(setup.gm.uid).cookie,
    playerA: cookieFor(setup.playerA.uid).cookie,
    playerB: cookieFor(setup.playerB.uid).cookie,
  };
  return {
    dataDir,
    setup,
    opened,
    cookie: (role: PartyRole) => cookies[role],
    open: async (role: PartyRole, ip?: string) => {
      const stream = await openPartySse({
        cookie: cookies[role],
        partyId: setup.party.id,
        ip: ip ?? `203.0.113.${ipCounter++}`,
      });
      opened.push(stream);
      return stream;
    },
    cleanup: async () => {
      await Promise.all(opened.map((stream) => stream.close()));
      opened.length = 0;
      removeDir(dataDir);
    },
  };
}

/** Дождаться `retry`/`ready` общего live-транспорта. */
export async function expectPartyReady(probe: SseProbe | null): Promise<void> {
  await expectDisplayReady(probe);
}
