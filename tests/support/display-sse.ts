/**
 * Инструменты для SSE-тестов экрана: вызов route-адаптера без HTTP-сервера,
 * разбор потока по кадрам и чтение процессных счётчиков, чтобы проверять
 * очистку слушателей, соединений и таймеров. Нужны двум файлам тестов (поток
 * и лимиты), поэтому живут в support, а не копируются.
 */

import { GET as displayEventsGet } from '@/app/api/display/[token]/events/route';
import { resetAuthRateLimits } from '@/lib/security/rate-limit';

import { removeDir } from './data-dir';
import { issueDisplayToken } from './party-display-grants';
import { setupParty } from './party-http';

export interface SseFrame {
  retry?: string;
  event: string | null;
  data: string | null;
}

function parseFrame(raw: string): SseFrame {
  let retry: string | undefined;
  let event: string | null = null;
  const data: string[] = [];
  for (const line of raw.split('\n')) {
    if (line.startsWith('retry:')) retry = line.slice(6).trim();
    else if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  return {
    ...(retry === undefined ? {} : { retry }),
    event,
    data: data.length > 0 ? data.join('\n') : null,
  };
}

export class SseProbe {
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly decoder = new TextDecoder();
  private buffer = '';
  private done = false;

  constructor(body: ReadableStream<Uint8Array>) {
    this.reader = body.getReader();
  }

  async nextFrame(): Promise<SseFrame | null> {
    for (;;) {
      const separator = this.buffer.indexOf('\n\n');
      if (separator !== -1) {
        const raw = this.buffer.slice(0, separator);
        this.buffer = this.buffer.slice(separator + 2);
        return parseFrame(raw);
      }
      if (this.done) {
        const rest = this.buffer.trim();
        this.buffer = '';
        return rest.length > 0 ? parseFrame(rest) : null;
      }
      const chunk = await this.reader.read();
      if (chunk.done) {
        this.done = true;
        continue;
      }
      this.buffer += this.decoder.decode(chunk.value, { stream: true });
    }
  }

  async nextEvent(): Promise<SseFrame | null> {
    for (;;) {
      const frame = await this.nextFrame();
      if (!frame) return null;
      if (frame.event !== null) return frame;
    }
  }

  async cancel(): Promise<void> {
    this.done = true;
    try {
      await this.reader.cancel();
    } catch {
      // Поток уже закрыт сервером.
    }
  }
}

/**
 * Открыть поток через route-адаптер. `close` отменяет читателя и aborts
 * запрос: оба пути обязаны снять соединение из реестра.
 */
export async function openDisplaySse(
  token: string,
  ip = '203.0.113.10',
): Promise<{
  response: Response;
  probe: SseProbe | null;
  controller: AbortController;
  close: () => Promise<void>;
}> {
  const controller = new AbortController();
  const request = new Request(`http://localhost/api/display/${token}/events`, {
    headers: { 'x-real-ip': ip, 'x-forwarded-for': ip },
    signal: controller.signal,
  });
  const response = await displayEventsGet(request, {
    params: Promise.resolve({ token }),
  });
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
      if (probe) {
        await probe.cancel();
      } else {
        await response.body?.cancel().catch(() => undefined);
      }
      controller.abort();
    },
  };
}

/**
 * Дождаться события с таймаутом; при таймауте поток закрывается. Это нужно
 * для проверки «чужой поток молчит»: отсутствие кадра нельзя доказать иначе.
 */
export async function nextEventWithin(
  probe: SseProbe,
  ms: number,
): Promise<SseFrame | null> {
  const timeout = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), ms);
  });
  const result = await Promise.race([probe.nextEvent(), timeout]);
  if (result === null) await probe.cancel();
  return result;
}

interface SseGlobal {
  __dcsDisplaySse?: { connections: Map<number, unknown> };
}

interface EventsGlobal {
  __dcsChangeEvents?: Set<unknown>;
}

export function activeSseConnections(): number {
  return (
    (globalThis as typeof globalThis & SseGlobal).__dcsDisplaySse?.connections
      .size ?? 0
  );
}

export function busListenerCount(): number {
  return (
    (globalThis as typeof globalThis & EventsGlobal).__dcsChangeEvents?.size ??
    0
  );
}

export type DisplaySseOpened = Awaited<ReturnType<typeof openDisplaySse>>;

export interface DisplaySseFixture {
  dataDir: string;
  setup: Awaited<ReturnType<typeof setupParty>>;
  token: string;
  opened: DisplaySseOpened[];
  open: (ip?: string) => Promise<DisplaySseOpened>;
  cleanup: () => Promise<void>;
}

/**
 * Общий сценарий двух SSE-файлов: переданный временный data-dir, стол мастера с
 * выпущенной ссылкой, сброс rate-limit и учёт открытых потоков для cleanup.
 * Разный только prefix логинов; иначе setup/afterEach пришлось бы копировать.
 */
export async function setupDisplaySse(
  prefix: string,
  dataDir: string,
): Promise<DisplaySseFixture> {
  const setup = await setupParty(prefix);
  const token = await issueDisplayToken(setup.party.id, setup.gmCookie);
  resetAuthRateLimits();
  const opened: DisplaySseOpened[] = [];

  return {
    dataDir,
    setup,
    token,
    opened,
    open: async (ip) => {
      const stream = await openDisplaySse(token, ip);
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
