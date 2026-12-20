import { vi } from 'vitest';

/**
 * Захватить вывод старта: человекочитаемый баннер учётных данных идёт в stdout,
 * JSON-события — в console.*. Каналы разделены, чтобы тесты могли проверять
 * отсутствие пароля в каждом, а JSON разбирать без смешивания с баннером.
 */
export function captureStartupOutput(): {
  human: string;
  events: Array<Record<string, unknown>>;
} {
  const human: string[] = [];
  const events: Array<Record<string, unknown>> = [];
  vi.spyOn(process.stdout, 'write').mockImplementation(((
    chunk: string | Uint8Array,
  ) => {
    human.push(
      typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'),
    );
    return true;
  }) as typeof process.stdout.write);
  const capture = (...args: unknown[]) => {
    for (const arg of args) {
      try {
        events.push(JSON.parse(String(arg)) as Record<string, unknown>);
      } catch {
        human.push(String(arg));
      }
    }
  };
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'info').mockImplementation(capture);
  vi.spyOn(console, 'warn').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
  return {
    get human() {
      return human.join('');
    },
    get events() {
      return events;
    },
  };
}
