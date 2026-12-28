type Handler = (event: Event) => void;

/** Minimal EventSource double for client transport tests. */
export class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  onerror: Handler | null = null;
  private readonly handlers = new Map<string, Handler[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, handler: Handler): void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler);
    this.handlers.set(type, list);
  }

  close(): void {
    this.closed = true;
  }

  emit(type: string, data?: string): void {
    const event =
      data === undefined ? new Event(type) : new MessageEvent(type, { data });
    for (const handler of this.handlers.get(type) ?? []) handler(event);
  }

  fail(): void {
    this.onerror?.(new Event('error'));
  }

  static reset(): void {
    FakeEventSource.instances = [];
  }
}
